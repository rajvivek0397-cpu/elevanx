"use server";

import { revalidatePath } from "next/cache";
import { productImportSchema, productInputSchema } from "@/lib/validation/product";
import { fieldErrorsOf, uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { createProduct, deleteProduct, importProducts, listBrandSkus, updateProduct, type ImportResult } from "@/lib/services/products";
import { analyzeProductRows, type ImportAnalysis } from "@/lib/domain/product-csv";
import { logActivity } from "@/lib/services/activity";
import { formToObject, withWriteAccess } from "./shared";

function revalidateCatalogue() {
  revalidatePath("/products");
  revalidatePath("/dashboard");
}

export async function createProductAction(
  _prev: ActionResult<{ id: string }> | null,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const parsed = productInputSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };

  return withWriteAccess(async ({ ws, supabase }) => {
    const product = await createProduct(supabase, ws, parsed.data);
    await logActivity(supabase, ws, { entityType: "product", entityId: product.id, action: "created", summary: `Added SKU ${product.sku}` });
    revalidateCatalogue();
    return { ok: true, data: { id: product.id }, message: `SKU ${product.sku} added.` };
  });
}

export async function updateProductAction(
  productId: string,
  _prev: ActionResult<{ id: string }> | null,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const id = uuidSchema.safeParse(productId);
  if (!id.success) return { ok: false, error: "Invalid product." };
  const parsed = productInputSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };

  return withWriteAccess(async ({ ws, supabase }) => {
    const product = await updateProduct(supabase, ws, id.data, parsed.data);
    await logActivity(supabase, ws, { entityType: "product", entityId: product.id, action: "updated", summary: `Updated SKU ${product.sku}` });
    revalidateCatalogue();
    return { ok: true, data: { id: product.id }, message: "Product updated." };
  });
}

export async function deleteProductAction(productId: string): Promise<ActionResult> {
  const id = uuidSchema.safeParse(productId);
  if (!id.success) return { ok: false, error: "Invalid product." };

  return withWriteAccess(async ({ ws, supabase }) => {
    const product = await deleteProduct(supabase, ws, id.data);
    await logActivity(supabase, ws, { entityType: "product", entityId: product.id, action: "deleted", summary: `Deleted SKU ${product.sku}` });
    revalidateCatalogue();
    return { ok: true, message: `SKU ${product.sku} deleted.` };
  });
}

export async function importProductsAction(input: {
  brand_id: string;
  file_name: string;
  rows: Record<string, unknown>[];
}): Promise<ActionResult<ImportResult>> {
  const parsed = productImportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid import." };

  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await importProducts(supabase, ws, {
      brandId: parsed.data.brand_id,
      fileName: parsed.data.file_name,
      rows: parsed.data.rows,
    });
    await logActivity(supabase, ws, {
      entityType: "product_import",
      entityId: result.importId,
      action: "imported",
      summary: `Imported ${result.imported} of ${result.analysis.counts.total} rows from ${parsed.data.file_name} for ${result.brandName}`,
    });
    revalidateCatalogue();
    return { ok: true, data: result, message: `${result.imported} products imported.` };
  });
}

/** Dry run: validates rows and flags duplicates without writing anything. */
export async function previewImportAction(input: {
  brand_id: string;
  file_name: string;
  rows: Record<string, unknown>[];
}): Promise<ActionResult<Omit<ImportAnalysis, "valid">>> {
  const parsed = productImportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid file." };

  return withWriteAccess(async ({ ws, supabase }) => {
    const existing = await listBrandSkus(supabase, ws, parsed.data.brand_id);
    const { rows, counts } = analyzeProductRows(parsed.data.rows, existing);
    return { ok: true, data: { rows, counts } };
  });
}
