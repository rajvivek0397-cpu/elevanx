import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import { normalizeSku } from "@/lib/domain/format";
import { MARKETPLACES, type Marketplace, type ReportKind } from "@/lib/domain/marketplace-report";
import { analyseMarketplaceLeakage, type CatalogueItem, type LeakageListing, type LeakageSale, type MarketplaceReports } from "@/lib/domain/marketplace-leakage";
import type { MarketplaceLeakage } from "@/lib/validation/marketplace-leakage";
import type { ImportListingsInput, ImportSalesReportInput } from "@/lib/validation/marketplace-report";
import { isSchemaError, ServiceError, toServiceError } from "./errors";
import { linkBrandReturns, saveOrderLines, type OrdersSaved } from "./returns";

/** PostgREST returns at most 1,000 rows per request, so bigger reads are paged. */
const PAGE = 1000;
const MAX_PAGES = 20;

async function requireBrand(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase.from("brands").select("id, name, category").eq("organization_id", ws.organization.id).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  if (!data) throw new ServiceError("Brand not found.");
  return data;
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

/** Every brand with the marketplace reports uploaded for it. */
export async function listMarketplaceBrands(supabase: ServerSupabase, ws: Workspace) {
  const [brands, uploads] = await Promise.all([
    supabase.from("brands").select("id, name, category").eq("organization_id", ws.organization.id).order("name").limit(500),
    supabase.from("marketplace_report_uploads").select("brand_id, marketplace, kind, created_at").eq("organization_id", ws.organization.id).order("created_at", { ascending: false }).limit(2000),
  ]);
  if (brands.error) throw toServiceError(brands.error, "load brands");
  if (uploads.error) throw toServiceError(uploads.error, "load marketplace reports");
  const byBrand = new Map<string, { reports: Set<string>; last: string }>();
  for (const u of uploads.data) {
    const entry = byBrand.get(u.brand_id) ?? { reports: new Set<string>(), last: u.created_at };
    entry.reports.add(`${u.marketplace}:${u.kind}`);
    byBrand.set(u.brand_id, entry);
  }
  return brands.data.map((b) => ({ ...b, reports: [...(byBrand.get(b.id)?.reports ?? [])].sort(), lastUpload: byBrand.get(b.id)?.last ?? null }));
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

export async function insertInChunks<T>(rows: T[], insert: (chunk: T[]) => PromiseLike<{ error: import("@supabase/supabase-js").PostgrestError | null }>, context: string) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await insert(rows.slice(i, i + 500));
    if (error) throw toServiceError(error, context);
  }
}

/** Creates the upload row, adds its lines, then removes the older report of the same marketplace and kind. */
export async function saveUpload(
  supabase: ServerSupabase,
  ws: Workspace,
  input: {
    brand_id: string;
    marketplace: Marketplace;
    kind: ReportKind;
    file_name: string;
    rows: number;
    skus: number;
    period_start: string | null;
    period_end: string | null;
    daily_rows?: number;
  },
  addLines: (uploadId: string) => Promise<void>,
) {
  const org = ws.organization.id;
  const { data: upload, error } = await supabase
    .from("marketplace_report_uploads")
    .insert({
      organization_id: org,
      brand_id: input.brand_id,
      marketplace: input.marketplace,
      kind: input.kind,
      file_name: input.file_name,
      row_count: input.rows,
      sku_count: input.skus,
      period_start: input.period_start,
      period_end: input.period_end,
      ...(input.kind === "sales" ? { daily_rows: input.daily_rows ?? 0 } : {}),
      created_by: ws.user.id,
    })
    .select("id")
    .single();
  if (error) throw toServiceError(error, "save the report");
  try {
    await addLines(upload.id);
  } catch (err) {
    await supabase.from("marketplace_report_uploads").delete().eq("organization_id", org).eq("id", upload.id);
    throw err;
  }
  // Only now remove the older report, so a failed upload never loses data.
  // Listings: the newest replaces all older ones. Sales reports are kept as
  // history for the Marketplace Performance agent: a new one replaces only
  // older ones whose dates overlap and that are the same sort of file (with
  // or without order dates), so a business report and an orders report for
  // the same month are both kept.
  let query = supabase
    .from("marketplace_report_uploads")
    .delete()
    .eq("organization_id", org)
    .eq("brand_id", input.brand_id)
    .eq("marketplace", input.marketplace)
    .eq("kind", input.kind)
    .neq("id", upload.id);
  if (input.kind === "sales" && input.period_start && input.period_end) {
    query = query.lte("period_start", input.period_end).gte("period_end", input.period_start);
    query = (input.daily_rows ?? 0) > 0 ? query.gt("daily_rows", 0) : query.eq("daily_rows", 0);
  }
  // Returns reports are kept as history too: a new one replaces only older ones with overlapping dates.
  if (input.kind === "returns" && input.period_start && input.period_end) {
    query = query.lte("period_start", input.period_end).gte("period_end", input.period_start);
  }
  const { data: old, error: delError } = await query.select("id");
  if (delError) throw toServiceError(delError, "replace the older report");
  return old.length;
}

export type MarketplaceImportResult = { lines: number; replaced: number; orders?: OrdersSaved | null };

export async function importListings(supabase: ServerSupabase, ws: Workspace, input: ImportListingsInput): Promise<MarketplaceImportResult> {
  await requireBrand(supabase, ws, input.brand_id);
  const org = ws.organization.id;
  const lines = input.lines.map((l) => ({ ...l, sku: normalizeSku(l.sku), listing_id: l.listing_id?.toUpperCase() || null }));
  const replaced = await saveUpload(
    supabase,
    ws,
    { brand_id: input.brand_id, marketplace: input.marketplace, kind: "listings", file_name: input.file_name, rows: lines.length, skus: new Set(lines.map((l) => l.sku)).size, period_start: null, period_end: null },
    (uploadId) =>
      insertInChunks(
        lines,
        (chunk) => supabase.from("marketplace_listings").insert(chunk.map((l) => ({ ...l, organization_id: org, brand_id: input.brand_id, upload_id: uploadId, marketplace: input.marketplace }))),
        "save the listings",
      ),
  );
  return { lines: lines.length, replaced };
}

export async function importSalesReport(supabase: ServerSupabase, ws: Workspace, input: ImportSalesReportInput): Promise<MarketplaceImportResult> {
  await requireBrand(supabase, ws, input.brand_id);
  const org = ws.organization.id;
  const lines = input.lines.map((l) => ({ ...l, sku: normalizeSku(l.sku), listing_id: l.listing_id?.toUpperCase() || null }));
  const daily = input.daily.map((d) => ({ ...d, sku: normalizeSku(d.sku) }));
  let ordersSaved: OrdersSaved | null = null;
  const replaced = await saveUpload(
    supabase,
    ws,
    {
      brand_id: input.brand_id,
      marketplace: input.marketplace,
      kind: "sales",
      file_name: input.file_name,
      rows: lines.length,
      skus: new Set(lines.map((l) => l.sku)).size,
      period_start: input.period_start,
      period_end: input.period_end,
      daily_rows: daily.length,
    },
    async (uploadId) => {
      const own = { organization_id: org, brand_id: input.brand_id, upload_id: uploadId, marketplace: input.marketplace };
      await insertInChunks(lines, (chunk) => supabase.from("marketplace_sales").insert(chunk.map((l) => ({ ...l, ...own }))), "save the sales lines");
      await insertInChunks(daily, (chunk) => supabase.from("marketplace_sales_daily").insert(chunk.map((d) => ({ ...d, ...own }))), "save the day-by-day sales");
      // Order-level lines also feed the Returns & RTO agent, so nothing is uploaded twice.
      if (input.orders.length) ordersSaved = await saveOrderLines(supabase, ws, { brandId: input.brand_id, marketplace: input.marketplace, uploadId, lines: input.orders });
    },
  );
  if (ordersSaved) await linkBrandReturns(supabase, input.brand_id);
  return { lines: lines.length, replaced, orders: ordersSaved };
}

export async function deleteMarketplaceUpload(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase.from("marketplace_report_uploads").delete().eq("organization_id", ws.organization.id).eq("id", id).select("brand_id").maybeSingle();
  if (error) throw toServiceError(error, "remove the report");
  if (!data) throw new ServiceError("Report not found.");
  return data.brand_id;
}

// ---------------------------------------------------------------------------
// Reading reports and working out leakage
// ---------------------------------------------------------------------------

async function listUploads(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase
    .from("marketplace_report_uploads")
    .select("id, marketplace, kind, file_name, row_count, sku_count, period_start, period_end, created_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return data;
}

async function readPaged<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: import("@supabase/supabase-js").PostgrestError | null }>) {
  const out: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const { data, error } = await read(page * PAGE, page * PAGE + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

async function buildReports(supabase: ServerSupabase, ws: Workspace, brandId: string, uploads: Awaited<ReturnType<typeof listUploads>>): Promise<MarketplaceReports[]> {
  const org = ws.organization.id;
  // Uploads come newest first. Sales reports are kept as history, so use the one that reaches the latest date.
  const latest = (m: Marketplace, k: ReportKind) =>
    uploads.filter((u) => u.marketplace === m && u.kind === k).reduce<(typeof uploads)[number] | undefined>((best, u) => (!best || (u.period_end ?? "") > (best.period_end ?? "") ? u : best), undefined);
  return Promise.all(
    MARKETPLACES.map(async (marketplace): Promise<MarketplaceReports> => {
      const lu = latest(marketplace, "listings");
      const su = latest(marketplace, "sales");
      const [listings, sales] = await Promise.all([
        lu
          ? readPaged((from, to) =>
              supabase
                .from("marketplace_listings")
                .select("sku, listing_id, title, price, mrp, quantity, status, status_detail")
                .eq("organization_id", org)
                .eq("upload_id", lu.id)
                .order("id")
                .range(from, to),
            )
          : null,
        su
          ? readPaged((from, to) =>
              supabase
                .from("marketplace_sales")
                .select("sku, listing_id, title, units, revenue, sessions, buy_box_pct")
                .eq("organization_id", org)
                .eq("upload_id", su.id)
                .order("id")
                .range(from, to),
            )
          : null,
      ]);
      const num = (v: number | string | null) => (v === null ? null : Number(v));
      return {
        marketplace,
        listings: lu && listings ? { file: lu.file_name, lines: listings.map((l): LeakageListing => ({ ...l, price: num(l.price), mrp: num(l.mrp) })) } : null,
        sales:
          su && sales && su.period_start && su.period_end
            ? { file: su.file_name, from: su.period_start, to: su.period_end, lines: sales.map((s): LeakageSale => ({ ...s, revenue: num(s.revenue), buy_box_pct: num(s.buy_box_pct) })) }
            : null,
      };
    }),
  );
}

async function loadCatalogue(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<CatalogueItem[]> {
  const { data, error } = await supabase.from("products").select("sku, name, mrp, selling_price").eq("organization_id", ws.organization.id).eq("brand_id", brandId).limit(2000);
  if (error) throw toServiceError(error, "load the catalogue");
  return data.map((p) => ({ ...p, mrp: Number(p.mrp), selling_price: Number(p.selling_price) }));
}

/**
 * Leakage for the audit, or null when the brand has no marketplace reports
 * (or the database update for them hasn't been run yet).
 */
export async function loadMarketplaceLeakage(supabase: ServerSupabase, ws: Workspace, brandId: string, catalogue?: CatalogueItem[]): Promise<MarketplaceLeakage | null> {
  try {
    const uploads = await listUploads(supabase, ws, brandId);
    if (!uploads.length) return null;
    const [reports, cat] = await Promise.all([buildReports(supabase, ws, brandId, uploads), catalogue ? Promise.resolve(catalogue) : loadCatalogue(supabase, ws, brandId)]);
    return analyseMarketplaceLeakage(reports, cat);
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && isSchemaError(err as { code: string })) return null;
    if (err instanceof ServiceError) throw err;
    throw toServiceError(err as import("@supabase/supabase-js").PostgrestError, "load the marketplace reports");
  }
}

/** A brand's uploaded marketplace reports and the leakage worked out from them. */
export async function getBrandMarketplaceReports(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data: brand, error } = await supabase.from("brands").select("id, name, category, website_url").eq("organization_id", ws.organization.id).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  if (!brand) return null;
  let uploads: Awaited<ReturnType<typeof listUploads>>;
  try {
    uploads = await listUploads(supabase, ws, brandId);
  } catch (err) {
    throw toServiceError(err as import("@supabase/supabase-js").PostgrestError, "load the marketplace reports");
  }
  const [reports, catalogue] = await Promise.all([
    buildReports(supabase, ws, brandId, uploads).catch((err) => {
      throw toServiceError(err, "load the marketplace reports");
    }),
    loadCatalogue(supabase, ws, brandId),
  ]);
  const leakage = uploads.length ? analyseMarketplaceLeakage(reports, catalogue) : null;
  return { brand, uploads, leakage, catalogueSkus: catalogue.length };
}
