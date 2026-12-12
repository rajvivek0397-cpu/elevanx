"use server";

import { revalidatePath } from "next/cache";
import { importListingsSchema, importSalesReportSchema } from "@/lib/validation/marketplace-report";
import { uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { deleteMarketplaceUpload, importListings, importSalesReport, type MarketplaceImportResult } from "@/lib/services/marketplace-reports";
import { logActivity } from "@/lib/services/activity";
import { MARKETPLACE_LABELS } from "@/lib/domain/marketplace-report";
import { withWriteAccess } from "./shared";

function firstIssue(issues: { message: string; path: PropertyKey[] }[]) {
  const i = issues[0];
  if (!i) return "Some values are invalid.";
  const row = i.path[0] === "lines" && typeof i.path[1] === "number" ? ` (line ${i.path[1] + 1} of the file's data)` : "";
  return `${i.message}${row}`;
}

export async function importListingsAction(input: unknown): Promise<ActionResult<MarketplaceImportResult>> {
  const parsed = importListingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await importListings(supabase, ws, parsed.data);
    await logActivity(supabase, ws, {
      entityType: "brand",
      entityId: parsed.data.brand_id,
      action: "marketplace_listings_upload",
      summary: `Uploaded a ${MARKETPLACE_LABELS[parsed.data.marketplace]} listings report (${parsed.data.file_name})`,
    });
    revalidatePath("/audits/marketplace", "layout");
    revalidatePath("/performance", "layout");
    revalidatePath("/returns", "layout");
    return { ok: true, data: result };
  });
}

export async function importSalesReportAction(input: unknown): Promise<ActionResult<MarketplaceImportResult>> {
  const parsed = importSalesReportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await importSalesReport(supabase, ws, parsed.data);
    await logActivity(supabase, ws, {
      entityType: "brand",
      entityId: parsed.data.brand_id,
      action: "marketplace_sales_upload",
      summary: `Uploaded a ${MARKETPLACE_LABELS[parsed.data.marketplace]} sales report (${parsed.data.file_name})`,
    });
    revalidatePath("/audits/marketplace", "layout");
    revalidatePath("/performance", "layout");
    revalidatePath("/returns", "layout");
    return { ok: true, data: result };
  });
}

export async function deleteMarketplaceUploadAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid report." };
  return withWriteAccess(async ({ ws, supabase }) => {
    await deleteMarketplaceUpload(supabase, ws, parsed.data);
    revalidatePath("/audits/marketplace", "layout");
    revalidatePath("/performance", "layout");
    revalidatePath("/returns", "layout");
    return { ok: true, message: "Report removed." };
  });
}
