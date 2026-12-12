import "server-only";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import { buildSourceRows, readiness, type DataCounts, type SourceCount } from "@/lib/domain/data-uploads";
import { isSchemaError, toServiceError } from "./errors";

type Res<T> = { data: T[] | null; error: PostgrestError | null };

/** Rows → file count and newest date. A table that doesn't exist yet (database update not run) gives null instead of an error. */
function tally<T extends { created_at: string }>(res: Res<T>, context: string, filter: (r: T) => boolean = () => true): SourceCount {
  if (res.error) {
    if (isSchemaError(res.error)) return null;
    throw toServiceError(res.error, context);
  }
  const rows = (res.data ?? []).filter(filter);
  return { files: rows.length, lastAt: rows.reduce<string | null>((m, r) => (m === null || r.created_at > m ? r.created_at : m), null) };
}

/** Every file a brand has uploaded, counted from each agent's own upload table. Nothing is copied. */
export async function getBrandDataUploads(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const org = ws.organization.id;
  const { data: brand, error } = await supabase.from("brands").select("id, name, category").eq("organization_id", org).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  if (!brand) return null;

  const byBrand = <Q extends { eq: (c: string, v: string) => Q }>(q: Q) => q.eq("organization_id", org).eq("brand_id", brandId);
  const newest = { ascending: false } as const;
  const [runs, photos, costs, competitors, reports, inventory, ads, research, imports] = await Promise.all([
    byBrand(supabase.from("product_intelligence_runs").select("id, sku_count, created_at")).order("created_at", newest).limit(500),
    byBrand(supabase.from("creative_images").select("sku, created_at")).order("created_at", newest).limit(5000),
    byBrand(supabase.from("pricing_costs").select("sku, created_at:updated_at")).order("updated_at", newest).limit(5000),
    byBrand(supabase.from("competitor_prices").select("id, created_at")).order("created_at", newest).limit(5000),
    byBrand(supabase.from("marketplace_report_uploads").select("kind, created_at")).order("created_at", newest).limit(2000),
    byBrand(supabase.from("inventory_uploads").select("kind, created_at")).order("created_at", newest).limit(2000),
    byBrand(supabase.from("ads_uploads").select("id, created_at")).order("created_at", newest).limit(2000),
    byBrand(supabase.from("market_research_uploads").select("kind, created_at")).order("created_at", newest).limit(2000),
    byBrand(supabase.from("product_imports").select("id, created_at")).order("created_at", newest).limit(500),
  ]);

  const ctx = "load the brand's uploads";
  const photoCount = tally(photos, ctx);
  const skuCount = runs.data?.[0]?.sku_count;
  const counts: DataCounts = {
    sku_sheet: (() => {
      const c = tally(runs, ctx);
      return c && c.files ? { ...c, detail: `${c.files === 1 ? "1 sheet" : `${c.files} sheets`}, latest has ${skuCount?.toLocaleString("en-IN")} SKUs` } : c;
    })(),
    photos: photoCount && photoCount.files ? { ...photoCount, detail: `${photoCount.files.toLocaleString("en-IN")} photos for ${new Set((photos.data ?? []).map((p) => p.sku)).size} SKUs` } : photoCount,
    costs: tally(costs as Res<{ sku: string; created_at: string }>, ctx),
    competitor_prices: tally(competitors, ctx),
    mp_listings: tally(reports, ctx, (r) => r.kind === "listings"),
    mp_sales: tally(reports, ctx, (r) => r.kind === "sales"),
    mp_returns: tally(reports, ctx, (r) => r.kind === "returns"),
    stock: tally(inventory, ctx, (r) => r.kind === "stock"),
    sales_history: tally(inventory, ctx, (r) => r.kind === "sales"),
    ads: tally(ads, ctx),
    research_competitors: tally(research, ctx, (r) => r.kind === "competitors"),
    research_keywords: tally(research, ctx, (r) => r.kind === "keywords"),
    catalogue: tally(imports, ctx),
  };

  const latestRunId = runs.data?.[0]?.id ?? null;
  const rows = buildSourceRows(brand.id, counts, latestRunId);
  return { brand, rows, latestRunId, ...readiness(rows) };
}

/** Brands for the hub's brand picker, with how many of the required files are in. */
export async function listDataUploadBrands(supabase: ServerSupabase, ws: Workspace) {
  const { data, error } = await supabase.from("brands").select("id").eq("organization_id", ws.organization.id).order("name").limit(200);
  if (error) throw toServiceError(error, "load brands");
  const loaded = await Promise.all((data ?? []).map((b) => getBrandDataUploads(supabase, ws, b.id)));
  return loaded.flatMap((l) => {
    if (!l) return [];
    const last = l.rows.reduce<string | null>((m, r) => (r.lastAt && (m === null || r.lastAt > m) ? r.lastAt : m), null);
    return [{ id: l.brand.id, name: l.brand.name, category: l.brand.category, ready: l.ready, total: l.total, lastAt: last, missing: l.rows.filter((r) => !r.optional && r.status !== "ready").map((r) => r.title) }];
  });
}
