import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import { MARKETPLACES } from "@/lib/domain/pricing";
import { LEAKAGE_KIND_LABELS } from "@/lib/validation/marketplace-leakage";
import type { AdsPart, AuditPart, BrandSnapshot, LeakagePart, PricingPart, Section, StockPart } from "@/lib/domain/brand-overview";
import { getBrandInventory } from "./inventory";
import { getBrandAds } from "./ads";
import { getPricingRun } from "./pricing";
import { loadMarketplaceLeakage } from "./marketplace-reports";
import { ServiceError, toServiceError } from "./errors";

/** Brands worked out at the same time, so a big workspace doesn't flood the database. */
const CONCURRENCY = 3;

const errorMessage = (err: unknown) => (err instanceof ServiceError ? err.message : "Couldn't load this right now.");

async function section<T>(load: () => Promise<T | null>, context: string): Promise<Section<T>> {
  try {
    const data = await load();
    return data === null ? { state: "empty" } : { state: "ok", data };
  } catch (err) {
    console.error(`[dashboard overview] ${context}:`, err);
    return { state: "error", message: errorMessage(err) };
  }
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** Which brands have data for each agent. A failed lookup (e.g. a database update not run yet) is kept as an error, not thrown. */
async function whoHasData(supabase: ServerSupabase, ws: Workspace) {
  const org = ws.organization.id;
  const brandIds = async (table: "marketplace_report_uploads" | "inventory_uploads" | "ads_uploads") => {
    const { data, error } = await supabase.from(table).select("brand_id").eq("organization_id", org).limit(5000);
    if (error) throw toServiceError(error, `load ${table}`);
    return new Set(data.map((r) => r.brand_id));
  };
  const settle = async <T,>(p: Promise<T>): Promise<{ ok: true; value: T } | { ok: false; message: string }> => {
    try {
      return { ok: true, value: await p };
    } catch (err) {
      console.error("[dashboard overview]", err);
      return { ok: false, message: errorMessage(err) };
    }
  };

  const [audits, leakage, stock, ads, runs] = await Promise.all([
    settle(
      (async () => {
        const { data, error } = await supabase
          .from("audit_jobs")
          .select("id, brand_id, audit_type, overall_score, completed_at")
          .eq("organization_id", org)
          .eq("status", "completed")
          .order("completed_at", { ascending: false })
          .limit(1000);
        if (error) throw toServiceError(error, "load audits");
        const latest = new Map<string, AuditPart>();
        for (const a of data) if (!latest.has(a.brand_id)) latest.set(a.brand_id, { id: a.id, score: a.overall_score, type: a.audit_type, completedAt: a.completed_at });
        return latest;
      })(),
    ),
    settle(brandIds("marketplace_report_uploads")),
    settle(brandIds("inventory_uploads")),
    settle(brandIds("ads_uploads")),
    settle(
      (async () => {
        const { data, error } = await supabase.from("product_intelligence_runs").select("id, brand_id").eq("organization_id", org).order("created_at", { ascending: false }).limit(1000);
        if (error) throw toServiceError(error, "load product analyses");
        const latest = new Map<string, string>();
        for (const r of data) if (!latest.has(r.brand_id)) latest.set(r.brand_id, r.id);
        return latest;
      })(),
    ),
  ]);
  return { audits, leakage, stock, ads, runs };
}

async function leakageFor(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<LeakagePart | null> {
  const l = await loadMarketplaceLeakage(supabase, ws, brandId);
  if (!l) return null;
  const revenues = l.marketplaces.map((m) => m.monthly_revenue).filter((v): v is number => v !== null);
  const top = [...l.by_kind].filter((k) => k.monthly_loss > 0).sort((a, b) => b.monthly_loss - a.monthly_loss)[0];
  return {
    monthlyLoss: l.monthly_loss,
    monthlyRevenue: revenues.length ? revenues.reduce((s, v) => s + v, 0) : null,
    issues: l.by_kind.reduce((s, k) => s + k.count, 0),
    topKind: top ? { label: LEAKAGE_KIND_LABELS[top.kind], count: top.count, monthlyLoss: top.monthly_loss } : null,
  };
}

async function stockFor(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<StockPart | null> {
  const inv = await getBrandInventory(supabase, ws, brandId);
  if (!inv || !inv.analysis.skus.length) return null;
  const { summary } = inv.analysis;
  const high = inv.alerts.filter((a) => a.severity === "high");
  return {
    skuCount: summary.skuCount,
    outOfStock: summary.statusCounts.out_of_stock,
    runningOut: summary.statusCounts.critical,
    reorder: summary.statusCounts.reorder,
    highAlerts: high.length,
    otherAlerts: inv.alerts.length - high.length,
    topAlert: inv.alerts[0] ? { sku: inv.alerts[0].sku, message: inv.alerts[0].message } : null,
  };
}

async function adsFor(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<AdsPart | null> {
  const ads = await getBrandAds(supabase, ws, brandId);
  if (!ads || !ads.uploads.length) return null;
  const { totals, settings, campaigns, terms } = ads.analysis;
  return {
    spend: totals.spend,
    adSales: totals.sales,
    acosPct: totals.acosPct,
    targetAcosPct: settings.targetAcosPct,
    wastedSpend: totals.wastedSpend,
    wastedSharePct: totals.wastedSharePct,
    wastingCampaigns: campaigns.filter((c) => c.status === "wasting").length,
    negateTerms: terms.negate.length,
  };
}

async function pricingFor(supabase: ServerSupabase, ws: Workspace, runId: string): Promise<PricingPart | null> {
  const run = await getPricingRun(supabase, ws, runId);
  if (!run) return null;
  const priced = run.rows.map((r) => r.pricing).filter((p) => MARKETPLACES.some((m) => p.channels[m].current));
  // Nothing to say about margins until costs have been added.
  if (!priced.length) return null;
  const target = run.settings.targetMarginPct;
  return {
    runId,
    skuCount: run.summary.skuCount,
    withCost: run.summary.withCost,
    lossMaking: priced.filter((p) => MARKETPLACES.some((m) => (p.channels[m].current?.profit ?? 0) < 0)).length,
    belowTarget: priced.filter((p) => MARKETPLACES.some((m) => (p.channels[m].current?.marginPct ?? Infinity) < target)).length,
    averageMarginPct: run.summary.averageMarginPct.amazon ?? run.summary.averageMarginPct.flipkart,
    targetMarginPct: target,
  };
}

/** Every brand with the headline figure from each agent. Each part loads on its own, so one failure never blanks the dashboard. */
export async function getBrandOverview(supabase: ServerSupabase, ws: Workspace): Promise<BrandSnapshot[]> {
  const [{ data: brands, error }, has] = await Promise.all([
    supabase.from("brands").select("id, name, category").eq("organization_id", ws.organization.id).order("name").limit(500),
    whoHasData(supabase, ws),
  ]);
  if (error) throw toServiceError(error, "load brands");

  const failed = (r: { ok: false; message: string }): Section<never> => ({ state: "error", message: r.message });

  return mapLimit(brands, CONCURRENCY, async (b): Promise<BrandSnapshot> => {
    const runId = has.runs.ok ? has.runs.value.get(b.id) : undefined;
    const [leakage, stock, ads, pricing] = await Promise.all([
      !has.leakage.ok ? failed(has.leakage) : has.leakage.value.has(b.id) ? section(() => leakageFor(supabase, ws, b.id), `leakage for ${b.id}`) : ({ state: "empty" } as const),
      !has.stock.ok ? failed(has.stock) : has.stock.value.has(b.id) ? section(() => stockFor(supabase, ws, b.id), `inventory for ${b.id}`) : ({ state: "empty" } as const),
      !has.ads.ok ? failed(has.ads) : has.ads.value.has(b.id) ? section(() => adsFor(supabase, ws, b.id), `ads for ${b.id}`) : ({ state: "empty" } as const),
      !has.runs.ok ? failed(has.runs) : runId ? section(() => pricingFor(supabase, ws, runId), `pricing for ${b.id}`) : ({ state: "empty" } as const),
    ]);
    const audit: Section<AuditPart> = !has.audits.ok
      ? failed(has.audits)
      : has.audits.value.has(b.id)
        ? { state: "ok", data: has.audits.value.get(b.id)! }
        : { state: "empty" };
    return { ...b, audit, leakage, stock, ads, pricing };
  });
}
