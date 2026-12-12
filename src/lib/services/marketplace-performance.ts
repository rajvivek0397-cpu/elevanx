import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import { createHash } from "node:crypto";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import { analysePerformance, type HealthCheck, type PerfDailyLine, type PerfSalesLine, type PerfUpload, type PerformanceAnalysis } from "@/lib/domain/marketplace-performance";
import type { HealthCheckInput } from "@/lib/validation/marketplace-performance";
import { describeClaudeError, isClaudeConfigured } from "@/lib/ai/claude";
import { PROMPT_VERSION, performanceReportSchema, writePerformanceReport, type PerformanceReport } from "@/lib/ai/marketplace-performance";
import { ServiceError, toServiceError } from "./errors";

/** PostgREST returns at most 1,000 rows per request, so bigger reads are paged. */
const PAGE = 1000;
const MAX_ROWS = 120_000;
/** Day lines older than this are not needed: the analysis looks at the last 12 weeks. */
const HISTORY_DAYS = 120;

async function getBrand(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase.from("brands").select("id, name, category").eq("organization_id", ws.organization.id).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  return data;
}

async function readPaged<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: import("@supabase/supabase-js").PostgrestError | null }>, context: string) {
  const out: T[] = [];
  for (let at = 0; at < MAX_ROWS; at += PAGE) {
    const { data, error } = await read(at, at + PAGE - 1);
    if (error) throw toServiceError(error, context);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

const num = (v: number | string | null) => (v === null ? null : Number(v));

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

/** Every brand, with its sales reports, health checks and whether a report exists. */
export async function listPerformanceBrands(supabase: ServerSupabase, ws: Workspace) {
  const org = ws.organization.id;
  const [brands, uploads, checks, reports] = await Promise.all([
    supabase.from("brands").select("id, name, category").eq("organization_id", org).order("name").limit(500),
    supabase.from("marketplace_report_uploads").select("brand_id, marketplace, period_end, daily_rows").eq("organization_id", org).eq("kind", "sales").limit(5000),
    supabase.from("marketplace_health_checks").select("brand_id, checked_on").eq("organization_id", org).limit(5000),
    supabase.from("marketplace_performance_reports").select("brand_id, updated_at").eq("organization_id", org).limit(1000),
  ]);
  if (brands.error) throw toServiceError(brands.error, "load brands");
  if (uploads.error) throw toServiceError(uploads.error, "load sales reports");
  if (checks.error) throw toServiceError(checks.error, "load health checks");
  if (reports.error) throw toServiceError(reports.error, "load performance reports");
  const byBrand = new Map<string, { reports: number; marketplaces: Set<string>; dataTo: string | null; orderLevel: boolean }>();
  for (const u of uploads.data) {
    const e = byBrand.get(u.brand_id) ?? { reports: 0, marketplaces: new Set<string>(), dataTo: null, orderLevel: false };
    e.reports += 1;
    e.marketplaces.add(u.marketplace);
    if (u.period_end && (!e.dataTo || u.period_end > e.dataTo)) e.dataTo = u.period_end;
    if (u.daily_rows > 0) e.orderLevel = true;
    byBrand.set(u.brand_id, e);
  }
  const checksBy = new Map<string, string>();
  for (const c of checks.data) if (!checksBy.has(c.brand_id) || c.checked_on > checksBy.get(c.brand_id)!) checksBy.set(c.brand_id, c.checked_on);
  const reportAt = new Map(reports.data.map((r) => [r.brand_id, r.updated_at]));
  return brands.data.map((b) => {
    const e = byBrand.get(b.id);
    return {
      ...b,
      salesReports: e?.reports ?? 0,
      marketplaces: [...(e?.marketplaces ?? [])].sort(),
      dataTo: e?.dataTo ?? null,
      orderLevel: e?.orderLevel ?? false,
      lastHealthCheck: checksBy.get(b.id) ?? null,
      reportAt: reportAt.get(b.id) ?? null,
    };
  });
}

// ---------------------------------------------------------------------------
// Reading a brand's performance
// ---------------------------------------------------------------------------

async function loadUploads(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase
    .from("marketplace_report_uploads")
    .select("id, marketplace, file_name, row_count, period_start, period_end, daily_rows, created_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .eq("kind", "sales")
    .order("period_end", { ascending: false })
    .limit(60);
  if (error) throw toServiceError(error, "load the sales reports");
  return data.filter((u): u is typeof u & { period_start: string; period_end: string } => Boolean(u.period_start && u.period_end));
}

async function loadHealthChecks(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<HealthCheck[]> {
  const { data, error } = await supabase
    .from("marketplace_health_checks")
    .select("id, marketplace, checked_on, seller_rating, product_rating, ratings_count, order_defect_pct, cancellation_pct, late_dispatch_pct, account_health_score, note")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .order("checked_on", { ascending: false })
    .limit(200);
  if (error) throw toServiceError(error, "load the health checks");
  return data.map((h) => ({
    ...h,
    seller_rating: num(h.seller_rating),
    product_rating: num(h.product_rating),
    order_defect_pct: num(h.order_defect_pct),
    cancellation_pct: num(h.cancellation_pct),
    late_dispatch_pct: num(h.late_dispatch_pct),
  }));
}

async function loadBrandPerformance(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const brand = await getBrand(supabase, ws, brandId);
  if (!brand) return null;
  const org = ws.organization.id;
  const [uploads, health] = await Promise.all([loadUploads(supabase, ws, brandId), loadHealthChecks(supabase, ws, brandId)]);
  // Only the reports the analysis can use: the newest few per marketplace.
  const ids = uploads.map((u) => u.id);
  const dailyIds = uploads.filter((u) => u.daily_rows > 0).map((u) => u.id);
  const latestDay = uploads.map((u) => u.period_end).sort().pop();
  const since = latestDay ? new Date(Date.parse(`${latestDay}T00:00:00Z`) - HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10) : null;
  const [lines, daily] = await Promise.all([
    ids.length
      ? readPaged(
          (from, to) =>
            supabase
              .from("marketplace_sales")
              .select("upload_id, sku, title, units, revenue, sessions, buy_box_pct")
              .eq("organization_id", org)
              .in("upload_id", ids)
              .order("id")
              .range(from, to),
          "load the sales lines",
        )
      : Promise.resolve([]),
    dailyIds.length && since
      ? readPaged(
          (from, to) =>
            supabase
              .from("marketplace_sales_daily")
              .select("marketplace, sku, day, units, revenue, cancelled_units, returned_units")
              .eq("organization_id", org)
              .in("upload_id", dailyIds)
              .gte("day", since)
              .order("id")
              .range(from, to),
          "load the day-by-day sales",
        )
      : Promise.resolve([]),
  ]);
  const analysis = analysePerformance({
    uploads: uploads.map((u): PerfUpload => ({ id: u.id, marketplace: u.marketplace, file_name: u.file_name, period_start: u.period_start, period_end: u.period_end, daily_rows: u.daily_rows })),
    lines: lines.map((l): PerfSalesLine => ({ ...l, revenue: num(l.revenue), buy_box_pct: num(l.buy_box_pct) })),
    daily: daily.map((d): PerfDailyLine => ({ ...d, revenue: num(d.revenue) })),
    health,
  });
  const payload = reportPayload(brand, analysis);
  return { brand, uploads, health, analysis, payload, inputsHash: hashPayload(payload) };
}

function reportPayload(brand: { name: string; category: string }, a: PerformanceAnalysis) {
  const sku = (s: PerformanceAnalysis["skus"][number]) => ({
    marketplace: s.marketplace,
    sku: s.sku,
    name: s.title?.slice(0, 100) ?? null,
    trend: s.trend,
    flags: s.flags,
    sales_per_30_days: s.monthlyRevenue,
    sales_per_30_days_before: s.previousMonthlyRevenue,
    sales_change_rupees: s.revenueChange,
    sales_change_pct: s.revenueChangePct,
    units_per_30_days: s.monthlyUnits,
    units_per_30_days_before: s.previousMonthlyUnits,
    sessions: s.sessions,
    conversion_pct: s.conversionPct,
    conversion_pct_before: s.previousConversionPct,
    buy_box_pct: s.buyBoxPct,
    buy_box_pct_before: s.previousBuyBoxPct,
    return_rate_pct: s.returnRatePct,
    cancel_rate_pct: s.cancelRatePct,
  });
  const decliners = a.skus.filter((s) => (s.revenueChange ?? 0) < 0 || s.trend === "stopped" || s.trend === "declining");
  const growers = a.skus.filter((s) => (s.revenueChange ?? 0) > 0 && (s.trend === "growing" || s.trend === "new"));
  const flagged = a.skus.filter((s) => s.flags.length && !decliners.includes(s) && !growers.includes(s));
  return {
    brand,
    currency: "INR",
    data_up_to: a.totals.asOf,
    totals: {
      sales_per_30_days: a.totals.monthlyRevenue,
      sales_per_30_days_before: a.totals.previousMonthlyRevenue,
      sales_change_pct: a.totals.revenueChangePct,
      units_per_30_days: a.totals.monthlyUnits,
      cancel_rate_pct: a.totals.cancelRatePct,
      return_rate_pct: a.totals.returnRatePct,
    },
    by_marketplace: a.marketplaces.map((m) => ({
      marketplace: m.marketplace,
      numbers_from: m.source === "orders" ? "order-level files, last 30 days vs the 30 days before" : m.source === "reports" ? "the latest sales report vs the one before" : "no sales data",
      current: m.current,
      previous: m.previous,
      sales_change_pct: m.revenueChangePct,
      units_change_pct: m.unitsChangePct,
      traffic_now: m.traffic.current,
      traffic_before: m.traffic.previous,
      conversion_change_pct: m.conversionChangePct,
      buy_box_change_points: m.buyBoxChangePts,
      trend_by: m.trendBy,
      trend: m.trend.map((t) => ({ from: t.from, to: t.to, sales: t.revenue, units: t.units, partial: t.partial })),
    })),
    sku_counts: a.counts,
    skus_total: a.skus.length,
    biggest_decliners: decliners.slice(0, 15).map(sku),
    biggest_growers: growers.slice(0, 10).map(sku),
    other_flagged_skus: flagged.slice(0, 15).map(sku),
    account_health: a.health.map((h) => ({
      marketplace: h.marketplace,
      latest: h.latest,
      previous: h.previous,
      past_or_near_limits: h.alerts,
    })),
    data_notes: a.notes,
  };
}

const hashPayload = (payload: unknown) => createHash("sha256").update(JSON.stringify({ v: PROMPT_VERSION, p: payload })).digest("hex");

/** A brand's performance analysis, its sales reports, health checks and the latest report. */
export async function getBrandPerformance(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const loaded = await loadBrandPerformance(supabase, ws, brandId);
  if (!loaded) return null;
  const { data, error } = await supabase
    .from("marketplace_performance_reports")
    .select("report, inputs_hash, ai_model, updated_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the performance report");
  const parsed = data ? performanceReportSchema.safeParse(data.report) : null;
  return {
    brand: loaded.brand,
    uploads: loaded.uploads,
    health: loaded.health,
    analysis: loaded.analysis,
    report: data && parsed?.success ? { content: parsed.data, model: data.ai_model, updatedAt: data.updated_at, stale: data.inputs_hash !== loaded.inputsHash } : null,
  };
}

// ---------------------------------------------------------------------------
// Health checks
// ---------------------------------------------------------------------------

export async function addHealthCheck(supabase: ServerSupabase, ws: Workspace, input: HealthCheckInput) {
  if (!(await getBrand(supabase, ws, input.brand_id))) throw new ServiceError("Brand not found.");
  const { error } = await supabase.from("marketplace_health_checks").insert({ ...input, organization_id: ws.organization.id, created_by: ws.user.id });
  if (error) throw toServiceError(error, "save the health check");
}

export async function deleteHealthCheck(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase.from("marketplace_health_checks").delete().eq("organization_id", ws.organization.id).eq("id", id).select("brand_id").maybeSingle();
  if (error) throw toServiceError(error, "remove the health check");
  if (!data) throw new ServiceError("Health check not found.");
  return data.brand_id;
}

// ---------------------------------------------------------------------------
// Performance report (Claude)
// ---------------------------------------------------------------------------

export async function generatePerformanceReport(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<{ reused: boolean }> {
  const loaded = await loadBrandPerformance(supabase, ws, brandId);
  if (!loaded) throw new ServiceError("Brand not found.");
  const { analysis, payload, inputsHash } = loaded;
  if (!analysis.marketplaces.some((m) => m.current) && !analysis.health.length) {
    throw new ServiceError("Upload an Amazon or Flipkart sales report (Brand audits → Marketplace reports) or add a health check first.");
  }

  const { data: existing, error } = await supabase.from("marketplace_performance_reports").select("id, inputs_hash").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the performance report");
  if (existing?.inputs_hash === inputsHash) return { reused: true };

  if (!isClaudeConfigured()) throw new ServiceError("AI reports are switched off: ANTHROPIC_API_KEY is not set on the server.");
  let result: Awaited<ReturnType<typeof writePerformanceReport>>;
  try {
    result = await withAiUsage({ supabase, ws, brandId: brandId, agent: "marketplace-performance" }, () => writePerformanceReport(payload));
  } catch (err) {
    console.error("[performance ai]", err);
    throw new ServiceError(describeClaudeError(err));
  }
  const report = result.report as PerformanceReport as unknown as Json;
  const { error: saveError } = existing
    ? await supabase
        .from("marketplace_performance_reports")
        .update({ report, inputs_hash: inputsHash, ai_model: result.model, created_by: ws.user.id, updated_at: new Date().toISOString() })
        .eq("id", existing.id)
    : await supabase.from("marketplace_performance_reports").insert({ organization_id: ws.organization.id, brand_id: brandId, report, inputs_hash: inputsHash, ai_model: result.model, created_by: ws.user.id });
  if (saveError) throw toServiceError(saveError, "save the performance report");
  return { reused: false };
}
