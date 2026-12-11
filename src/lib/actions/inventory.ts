"use server";

import { revalidatePath } from "next/cache";
import { importSalesSchema, importStockSchema, inventorySettingsSchema } from "@/lib/validation/inventory";
import { uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { deleteUpload, generateInventoryReport, importSales, importStock, saveInventorySettings, type SalesImportResult, type StockImportResult } from "@/lib/services/inventory";
import { logActivity } from "@/lib/services/activity";
import { withWriteAccess } from "./shared";

function firstIssue(issues: { message: string; path: PropertyKey[] }[]) {
  const i = issues[0];
  if (!i) return "Some values are invalid.";
  const row = i.path[0] === "lines" && typeof i.path[1] === "number" ? ` (line ${i.path[1] + 1} of the file's data)` : "";
  return `${i.message}${row}`;
}

export async function saveInventorySettingsAction(input: unknown): Promise<ActionResult> {
  const parsed = inventorySettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    await saveInventorySettings(supabase, ws, parsed.data);
    revalidatePath(`/inventory/${parsed.data.brand_id}`);
    return { ok: true, message: "Reorder settings saved." };
  });
}

export async function importStockAction(input: unknown): Promise<ActionResult<StockImportResult>> {
  const parsed = importStockSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await importStock(supabase, ws, parsed.data);
    await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data.brand_id, action: "inventory_stock_upload", summary: `Uploaded a stock report (${parsed.data.file_name})` });
    revalidatePath("/inventory", "layout");
    return { ok: true, data: result };
  });
}

export async function importSalesAction(input: unknown): Promise<ActionResult<SalesImportResult>> {
  const parsed = importSalesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await importSales(supabase, ws, parsed.data);
    await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data.brand_id, action: "inventory_sales_upload", summary: `Uploaded sales history (${parsed.data.file_name})` });
    revalidatePath("/inventory", "layout");
    return { ok: true, data: result };
  });
}

export async function deleteInventoryUploadAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid file." };
  return withWriteAccess(async ({ ws, supabase }) => {
    await deleteUpload(supabase, ws, parsed.data);
    revalidatePath("/inventory", "layout");
    return { ok: true, message: "File removed." };
  });
}

export async function writeInventoryReportAction(brandId: string): Promise<ActionResult<{ reused: boolean }>> {
  const parsed = uuidSchema.safeParse(brandId);
  if (!parsed.success) return { ok: false, error: "Invalid brand." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await generateInventoryReport(supabase, ws, parsed.data);
    if (!result.reused) {
      await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data, action: "inventory_report", summary: "Wrote an inventory report" });
    }
    revalidatePath(`/inventory/${parsed.data}`);
    return { ok: true, data: result, message: result.reused ? "The report is already up to date." : "Report written." };
  });
}
