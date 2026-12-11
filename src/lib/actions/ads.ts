"use server";

import { revalidatePath } from "next/cache";
import { adsSettingsSchema, importAdsSchema } from "@/lib/validation/ads";
import { uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { deleteAdsUpload, generateAdsReport, importAds, saveAdsSettings, type AdsImportResult } from "@/lib/services/ads";
import { logActivity } from "@/lib/services/activity";
import { ADS_MARKETPLACE_LABELS, ADS_REPORT_TYPE_LABELS } from "@/lib/domain/ads";
import { withWriteAccess } from "./shared";

function firstIssue(issues: { message: string; path: PropertyKey[] }[]) {
  const i = issues[0];
  if (!i) return "Some values are invalid.";
  const row = i.path[0] === "lines" && typeof i.path[1] === "number" ? ` (line ${i.path[1] + 1} of the file's data)` : "";
  return `${i.message}${row}`;
}

export async function saveAdsSettingsAction(input: unknown): Promise<ActionResult> {
  const parsed = adsSettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    await saveAdsSettings(supabase, ws, parsed.data);
    revalidatePath(`/ads/${parsed.data.brand_id}`);
    return { ok: true, message: "Ad settings saved." };
  });
}

export async function importAdsAction(input: unknown): Promise<ActionResult<AdsImportResult>> {
  const parsed = importAdsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await importAds(supabase, ws, parsed.data);
    const kind = `${ADS_MARKETPLACE_LABELS[parsed.data.marketplace]} ${ADS_REPORT_TYPE_LABELS[parsed.data.report_type].toLowerCase()}`;
    await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data.brand_id, action: "ads_upload", summary: `Uploaded an ${kind} (${parsed.data.file_name})` });
    revalidatePath("/ads", "layout");
    return { ok: true, data: result };
  });
}

export async function deleteAdsUploadAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid file." };
  return withWriteAccess(async ({ ws, supabase }) => {
    await deleteAdsUpload(supabase, ws, parsed.data);
    revalidatePath("/ads", "layout");
    return { ok: true, message: "File removed." };
  });
}

export async function writeAdsReportAction(brandId: string): Promise<ActionResult<{ reused: boolean }>> {
  const parsed = uuidSchema.safeParse(brandId);
  if (!parsed.success) return { ok: false, error: "Invalid brand." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await generateAdsReport(supabase, ws, parsed.data);
    if (!result.reused) {
      await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data, action: "ads_report", summary: "Wrote ads recommendations" });
    }
    revalidatePath(`/ads/${parsed.data}`);
    return { ok: true, data: result, message: result.reused ? "The report is already up to date." : "Report written." };
  });
}
