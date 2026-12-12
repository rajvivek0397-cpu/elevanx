"use server";

import { revalidatePath } from "next/cache";
import { importReturnsReportSchema } from "@/lib/validation/returns";
import { uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { generateReturnsReport, importReturnsReport, type ReturnsImportResult } from "@/lib/services/returns";
import { logActivity } from "@/lib/services/activity";
import { MARKETPLACE_LABELS } from "@/lib/domain/marketplace-report";
import { withWriteAccess } from "./shared";

function firstIssue(issues: { message: string; path: PropertyKey[] }[]) {
  const i = issues[0];
  if (!i) return "Some values are invalid.";
  const row = i.path[0] === "lines" && typeof i.path[1] === "number" ? ` (line ${i.path[1] + 1} of the file's data)` : "";
  return `${i.message}${row}`;
}

export async function importReturnsReportAction(input: unknown): Promise<ActionResult<ReturnsImportResult>> {
  const parsed = importReturnsReportSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await importReturnsReport(supabase, ws, parsed.data);
    await logActivity(supabase, ws, {
      entityType: "brand",
      entityId: parsed.data.brand_id,
      action: "marketplace_returns_upload",
      summary: `Uploaded a ${MARKETPLACE_LABELS[parsed.data.marketplace]} returns report (${parsed.data.file_name})`,
    });
    revalidatePath("/audits/marketplace", "layout");
    revalidatePath("/returns", "layout");
    return { ok: true, data: result };
  });
}

export async function writeReturnsReportAction(brandId: string): Promise<ActionResult<{ reused: boolean }>> {
  const parsed = uuidSchema.safeParse(brandId);
  if (!parsed.success) return { ok: false, error: "Invalid brand." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await generateReturnsReport(supabase, ws, parsed.data);
    if (!result.reused) {
      await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data, action: "returns_report", summary: "Wrote a returns and RTO report" });
    }
    revalidatePath(`/returns/${parsed.data}`);
    return { ok: true, data: result, message: result.reused ? "The report is already up to date." : "Report written." };
  });
}
