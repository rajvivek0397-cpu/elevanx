import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ServerSupabase } from "@/lib/supabase/server";
import { listingProgress, summariseSales, summariseStock, type DailyLine, type StockRow, type StockUpload } from "@/lib/domain/client-portal";
import type { PerformanceReport } from "@/lib/ai/marketplace-performance";
import type { InventoryReport } from "@/lib/ai/inventory";
import type { PositioningReport } from "@/lib/ai/pricing";
import type { AdsReport } from "@/lib/ai/ads";
import type { MarketResearchReport } from "@/lib/ai/market-research";
import type { ReturnsReport } from "@/lib/ai/returns";
import { isSchemaError, toServiceError } from "./errors";

// Read-only data for the client portal. Every query runs with the client
// user's own session, so RLS limits it to the brands they belong to; the
// brand_id filters below only pick one of those brands.

const PAGE = 1000;
const MAX_ROWS = 60_000;
const HISTORY_DAYS = 100;

async function readPaged<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>, context: string) {
  const out: T[] = [];
  for (let at = 0; at < MAX_ROWS; at += PAGE) {
    const { data, error } = await read(at, at + PAGE - 1);
    if (error) {
      // A table from an agent that isn't set up yet just means "no data".
      if (isSchemaError(error)) return out;
      throw toServiceError(error, context);
    }
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

/** One query that returns rows, or [] when its table doesn't exist yet. */
async function rows<T>(q: PromiseLike<{ data: T[] | null; error: PostgrestError | null }>, context: string): Promise<T[]> {
  const { data, error } = await q;
  if (error) {
    if (isSchemaError(error)) return [];
    throw toServiceError(error, context);
  }
  return data ?? [];
}

function daysAgo(n: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

export async function loadDailySales(supabase: ServerSupabase, brandId: string) {
  const since = daysAgo(HISTORY_DAYS);
  const lines = await readPaged(
    (from, to) =>
      supabase
        .from("marketplace_sales_daily")
        .select("marketplace, sku, day, units, revenue, cancelled_units, returned_units")
        .eq("brand_id", brandId)
        .gte("day", since)
        .order("day")
        .order("id")
        .range(from, to),
    "load sales",
  );
  return lines.map((l): DailyLine => ({ ...l, units: Number(l.units), revenue: Number(l.revenue ?? 0), cancelled_units: Number(l.cancelled_units), returned_units: Number(l.returned_units) }));
}

export async function getSalesSummary(supabase: ServerSupabase, brandId: string) {
  return summariseSales(await loadDailySales(supabase, brandId));
}

export async function getCatalogue(supabase: ServerSupabase, brandId: string) {
  const [products, listings, latestRun] = await Promise.all([
    readPaged(
      (from, to) => supabase.from("products").select("id, sku, name, category, mrp, selling_price").eq("brand_id", brandId).order("sku").range(from, to),
      "load products",
    ),
    readPaged((from, to) => supabase.from("listing_content").select("sku, status, approved_at").eq("brand_id", brandId).order("id").range(from, to), "load listings"),
    rows(
      supabase.from("product_intelligence_runs").select("id, file_name, sku_count, created_at").eq("brand_id", brandId).order("created_at", { ascending: false }).limit(1),
      "load catalogue checks",
    ),
  ]);
  const run = latestRun[0] ?? null;
  const items = run
    ? await readPaged(
        (from, to) => supabase.from("product_intelligence_items").select("sku, name, readiness, completeness, missing").eq("run_id", run.id).order("line").range(from, to),
        "load catalogue checks",
      )
    : [];

  const readinessBySku = new Map(items.map((i) => [i.sku.trim().toUpperCase(), i]));
  const listingBySku = new Map<string, string>();
  for (const l of listings) {
    const k = l.sku.trim().toUpperCase();
    if (l.status === "approved" || !listingBySku.has(k)) listingBySku.set(k, l.status);
  }
  const skus = products.length ? products.map((p) => p.sku) : items.map((i) => i.sku);
  const progress = listingProgress(skus, listings);
  const avgReadiness = items.length ? Math.round(items.reduce((n, i) => n + i.readiness, 0) / items.length) : null;

  const list = (products.length ? products : items.map((i) => ({ id: i.sku, sku: i.sku, name: i.name ?? i.sku, category: null, mrp: null, selling_price: null }))).map((p) => {
    const key = p.sku.trim().toUpperCase();
    const check = readinessBySku.get(key);
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      mrp: p.mrp === null ? null : Number(p.mrp),
      sellingPrice: p.selling_price === null ? null : Number(p.selling_price),
      readiness: check?.readiness ?? null,
      missing: check?.missing ?? [],
      listing: (listingBySku.get(key) ?? "not_started") as "approved" | "draft" | "not_started",
    };
  });
  return { products: list, progress, avgReadiness, lastCheck: run };
}

export async function getStock(supabase: ServerSupabase, brandId: string, unitsLast30BySku?: Map<string, number>) {
  const uploads: StockUpload[] = await rows(
    supabase.from("inventory_uploads").select("id, source, as_of, created_at").eq("brand_id", brandId).eq("kind", "stock").order("created_at", { ascending: false }).limit(200),
    "load stock reports",
  );
  if (!uploads.length) return summariseStock([], []);
  const stockRows = await readPaged(
    (from, to) =>
      supabase
        .from("inventory_stock")
        .select("upload_id, source, location, sku, name, available, inbound, unsellable")
        .eq("brand_id", brandId)
        .in(
          "upload_id",
          // Only the newest upload per source is used, so only those are read.
          [...new Map(uploads.map((u) => [u.source, u.id])).values()],
        )
        .order("id")
        .range(from, to),
    "load stock",
  );
  const stock: StockRow[] = stockRows.map((r) => ({ ...r, available: Number(r.available ?? 0), inbound: Number(r.inbound ?? 0), unsellable: Number(r.unsellable ?? 0) }));
  return summariseStock(uploads, stock, unitsLast30BySku);
}

type LatestReport<T> = { report: T; updatedAt: string } | null;

async function latestReport<T>(supabase: ServerSupabase, table: "marketplace_performance_reports" | "inventory_reports" | "ads_reports" | "market_research_reports" | "pricing_reports" | "returns_reports", brandId: string): Promise<LatestReport<T>> {
  const data = await rows<{ report: unknown; updated_at: string }>(
    supabase.from(table).select("report, updated_at").eq("brand_id", brandId).order("updated_at", { ascending: false }).limit(1),
    "load reports",
  );
  const r = data[0];
  return r && r.report && typeof r.report === "object" ? { report: r.report as T, updatedAt: r.updated_at } : null;
}

export async function getAiReports(supabase: ServerSupabase, brandId: string) {
  const [performance, inventory, pricing, ads, research, returns] = await Promise.all([
    latestReport<PerformanceReport>(supabase, "marketplace_performance_reports", brandId),
    latestReport<InventoryReport>(supabase, "inventory_reports", brandId),
    latestReport<PositioningReport>(supabase, "pricing_reports", brandId),
    latestReport<AdsReport>(supabase, "ads_reports", brandId),
    latestReport<MarketResearchReport>(supabase, "market_research_reports", brandId),
    latestReport<ReturnsReport>(supabase, "returns_reports", brandId),
  ]);
  return { performance, inventory, pricing, ads, research, returns };
}

export type PortalRecommendation = {
  area: "Marketplaces" | "Stock" | "Pricing" | "Ads" | "Market" | "Returns";
  target: string;
  note: string;
  urgency: "today" | "this_week" | "this_month" | null;
  updatedAt: string;
};

const URGENCY_RANK = { today: 0, this_week: 1, this_month: 2 } as const;

/** Every action the AI agents recommended in the newest report of each kind, most urgent first. */
export function collectRecommendations(reports: Awaited<ReturnType<typeof getAiReports>>): PortalRecommendation[] {
  const out: PortalRecommendation[] = [];
  const arr = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  if (reports.performance) {
    for (const a of arr<{ target?: string; note?: string; urgency?: PortalRecommendation["urgency"] }>((reports.performance.report as unknown as Record<string, unknown>).actions))
      if (a.note) out.push({ area: "Marketplaces", target: a.target ?? "", note: a.note, urgency: a.urgency ?? null, updatedAt: reports.performance.updatedAt });
  }
  if (reports.inventory) {
    for (const a of arr<{ sku?: string; note?: string; urgency?: PortalRecommendation["urgency"] }>((reports.inventory.report as unknown as Record<string, unknown>).actions))
      if (a.note) out.push({ area: "Stock", target: a.sku ?? "", note: a.note, urgency: a.urgency ?? null, updatedAt: reports.inventory.updatedAt });
  }
  if (reports.pricing) {
    for (const a of arr<{ sku?: string; note?: string; action?: string }>((reports.pricing.report as unknown as Record<string, unknown>).sku_actions))
      if (a.note && a.action !== "keep_price") out.push({ area: "Pricing", target: a.sku ?? "", note: a.note, urgency: null, updatedAt: reports.pricing.updatedAt });
  }
  if (reports.ads) {
    for (const a of arr<{ target?: string; note?: string; urgency?: PortalRecommendation["urgency"] }>((reports.ads.report as unknown as Record<string, unknown>).actions))
      if (a.note) out.push({ area: "Ads", target: a.target ?? "", note: a.note, urgency: a.urgency ?? null, updatedAt: reports.ads.updatedAt });
  }
  if (reports.returns) {
    for (const a of arr<{ target?: string; note?: string; urgency?: PortalRecommendation["urgency"] }>((reports.returns.report as unknown as Record<string, unknown>).actions))
      if (a.note) out.push({ area: "Returns", target: a.target ?? "", note: a.note, urgency: a.urgency ?? null, updatedAt: reports.returns.updatedAt });
  }
  if (reports.research) {
    for (const o of arr<{ title?: string; note?: string; priority?: string }>((reports.research.report as unknown as Record<string, unknown>).opportunities))
      if (o.note) out.push({ area: "Market", target: o.title ?? "", note: o.note, urgency: o.priority === "high" ? "this_week" : "this_month", updatedAt: reports.research.updatedAt });
  }
  return out.sort((a, b) => (a.urgency ? URGENCY_RANK[a.urgency] : 3) - (b.urgency ? URGENCY_RANK[b.urgency] : 3));
}

export async function getHealthChecks(supabase: ServerSupabase, brandId: string) {
  return rows(
    supabase
      .from("marketplace_health_checks")
      .select("id, marketplace, checked_on, seller_rating, product_rating, ratings_count, order_defect_pct, cancellation_pct, late_dispatch_pct, account_health_score")
      .eq("brand_id", brandId)
      .order("checked_on", { ascending: false })
      .limit(10),
    "load health checks",
  );
}

export async function listFinishedAudits(supabase: ServerSupabase, brandId: string) {
  return rows(
    supabase.from("audit_jobs").select("id, audit_type, overall_score, completed_at, created_at").eq("brand_id", brandId).eq("status", "completed").eq("review_status", "approved").order("created_at", { ascending: false }).limit(10),
    "load audits",
  );
}

export async function listApprovals(supabase: ServerSupabase, brandId: string) {
  return rows(
    supabase
      .from("approvals")
      .select("id, title, kind, content, file_id, status, client_comment, decided_at, created_at, uploaded_files ( id, file_name )")
      .eq("brand_id", brandId)
      .order("created_at", { ascending: false })
      .limit(100),
    "load approvals",
  );
}

export async function listFiles(supabase: ServerSupabase, brandId: string) {
  return rows(
    supabase.from("uploaded_files").select("id, file_name, category, size_bytes, note, uploaded_side, created_at").eq("brand_id", brandId).order("created_at", { ascending: false }).limit(200),
    "load documents",
  );
}

export async function listRequests(supabase: ServerSupabase, brandId: string) {
  return rows(
    supabase.from("client_requests").select("id, title, details, category, status, response, raised_by, client_answer, answered_at, created_at, resolved_at").eq("brand_id", brandId).order("created_at", { ascending: false }).limit(100),
    "load requests",
  );
}

export async function getPlan(supabase: ServerSupabase, brandId: string) {
  const data = await rows(
    supabase.from("subscriptions").select("plan_name, services, status, renews_on, started_on").eq("brand_id", brandId).neq("status", "cancelled").limit(1),
    "load plan",
  );
  return data[0] ?? null;
}
