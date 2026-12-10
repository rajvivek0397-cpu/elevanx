import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { ProductFilter, ProductInput, ProductRow } from "@/lib/validation/product";
import { PRODUCTS_PAGE_SIZE } from "@/lib/domain/constants";
import { analyzeProductRows, type ImportAnalysis } from "@/lib/domain/product-csv";
import { ServiceError, toServiceError } from "./errors";
import { escapeLike } from "./brands";

export async function listProducts(supabase: ServerSupabase, ws: Workspace, filter: ProductFilter) {
  const from = (filter.page - 1) * PRODUCTS_PAGE_SIZE;
  let query = supabase
    .from("products")
    .select("id, sku, name, category, mrp, selling_price, currency, updated_at, brand_id, brands ( name )", {
      count: "exact",
    })
    .eq("organization_id", ws.organization.id)
    .order("updated_at", { ascending: false })
    .range(from, from + PRODUCTS_PAGE_SIZE - 1);

  if (filter.q) query = query.ilike("sku", `%${escapeLike(filter.q)}%`);
  if (filter.category) query = query.eq("category", filter.category);
  if (filter.brand) query = query.eq("brand_id", filter.brand);

  const { data, error, count } = await query;
  if (error) throw toServiceError(error, "load products");
  return { products: data, total: count ?? 0, pageSize: PRODUCTS_PAGE_SIZE };
}

export async function listProductCategories(supabase: ServerSupabase) {
  const { data, error } = await supabase.rpc("list_product_categories");
  if (error) throw toServiceError(error, "load categories");
  return data.map((r) => r.category);
}

export async function getProduct(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase
    .from("products")
    .select("*")
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the product");
  return data;
}

async function assertBrandInOrg(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase
    .from("brands")
    .select("id, name")
    .eq("organization_id", ws.organization.id)
    .eq("id", brandId)
    .maybeSingle();
  if (error) throw toServiceError(error, "check the brand");
  if (!data) throw new ServiceError("That brand was not found in your organization.");
  return data;
}

const toRow = (p: ProductRow) => ({
  sku: p.sku,
  name: p.name,
  category: p.category ?? null,
  mrp: p.mrp,
  selling_price: p.selling_price,
});

export async function createProduct(supabase: ServerSupabase, ws: Workspace, input: ProductInput) {
  await assertBrandInOrg(supabase, ws, input.brand_id);
  const { data, error } = await supabase
    .from("products")
    .insert({ ...toRow(input), brand_id: input.brand_id, organization_id: ws.organization.id, created_by: ws.user.id })
    .select("id, sku")
    .single();
  if (error) throw toServiceError(error, "add the product");
  return data;
}

export async function updateProduct(supabase: ServerSupabase, ws: Workspace, id: string, input: ProductInput) {
  await assertBrandInOrg(supabase, ws, input.brand_id);
  const { data, error } = await supabase
    .from("products")
    .update({ ...toRow(input), brand_id: input.brand_id })
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .select("id, sku")
    .single();
  if (error) throw toServiceError(error, "update the product");
  return data;
}

export async function deleteProduct(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase
    .from("products")
    .delete()
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .select("id, sku")
    .maybeSingle();
  if (error) throw toServiceError(error, "delete the product");
  if (!data) throw new ServiceError("Product not found.");
  return data;
}

/** All SKUs a brand already has, for duplicate detection. */
export async function listBrandSkus(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const skus: string[] = [];
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("products")
      .select("sku")
      .eq("organization_id", ws.organization.id)
      .eq("brand_id", brandId)
      .order("id")
      .range(from, from + pageSize - 1);
    if (error) throw toServiceError(error, "check existing SKUs");
    skus.push(...data.map((r) => r.sku));
    if (data.length < pageSize) break;
  }
  return skus;
}

export type ImportResult = {
  importId: string | null;
  brandName: string;
  analysis: Pick<ImportAnalysis, "counts"> & { problems: ImportAnalysis["rows"] };
  imported: number;
};

/**
 * Re-validates every CSV row on the server, skips duplicates (in the file and
 * already in the catalogue) and inserts the rest in batches.
 */
export async function importProducts(
  supabase: ServerSupabase,
  ws: Workspace,
  input: { brandId: string; fileName: string; rows: Record<string, unknown>[] },
): Promise<ImportResult> {
  const brand = await assertBrandInOrg(supabase, ws, input.brandId);
  const existing = await listBrandSkus(supabase, ws, input.brandId);
  const analysis = analyzeProductRows(input.rows, existing);

  let imported = 0;
  const batchSize = 500;
  for (let i = 0; i < analysis.valid.length; i += batchSize) {
    const batch = analysis.valid.slice(i, i + batchSize).map((p) => ({
      ...toRow(p),
      brand_id: input.brandId,
      organization_id: ws.organization.id,
      created_by: ws.user.id,
    }));
    const { error } = await supabase.from("products").insert(batch);
    if (error) {
      const err = toServiceError(error, "import products");
      throw new ServiceError(
        imported > 0 ? `${err.message} ${imported} products were imported before this error.` : err.message,
        err.code,
      );
    }
    imported += batch.length;
  }

  const duplicates = analysis.counts.duplicate_in_file + analysis.counts.duplicate_existing;
  const { data: record, error: recordError } = await supabase
    .from("product_imports")
    .insert({
      organization_id: ws.organization.id,
      brand_id: input.brandId,
      file_name: input.fileName,
      total_rows: analysis.counts.total,
      imported_rows: imported,
      duplicate_rows: duplicates,
      invalid_rows: analysis.counts.invalid,
      created_by: ws.user.id,
    })
    .select("id")
    .single();
  if (recordError) console.error("[product_imports]", recordError.message);

  return {
    importId: record?.id ?? null,
    brandName: brand.name,
    imported,
    analysis: { counts: analysis.counts, problems: analysis.rows.filter((r) => r.status !== "valid").slice(0, 200) },
  };
}

export async function listRecentImports(supabase: ServerSupabase, ws: Workspace, limit = 5) {
  const { data, error } = await supabase
    .from("product_imports")
    .select("id, file_name, total_rows, imported_rows, duplicate_rows, invalid_rows, created_at, brands ( name )")
    .eq("organization_id", ws.organization.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw toServiceError(error, "load recent imports");
  return data;
}
