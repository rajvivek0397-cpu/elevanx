"use server";

import { revalidatePath } from "next/cache";
import { addCompetitorSchema, importPricingSheetSchema, pricingSettingsSchema, saveCostsSchema } from "@/lib/validation/pricing";
import { uuidSchema, type ActionResult } from "@/lib/validation/shared";
import {
  addCompetitor,
  deleteCompetitor,
  generatePositioningReport,
  importPricingSheet,
  resetPricingSettings,
  saveCosts,
  savePricingSettings,
  type ImportResult,
} from "@/lib/services/pricing";
import { logActivity } from "@/lib/services/activity";
import type { PricingSettings } from "@/lib/domain/pricing";
import { withWriteAccess } from "./shared";

const firstIssue = (issues: { message: string; path: PropertyKey[] }[]) => {
  const i = issues[0];
  return i ? i.message : "Some values are invalid.";
};

export async function savePricingSettingsAction(input: unknown): Promise<ActionResult> {
  const parsed = pricingSettingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    await savePricingSettings(supabase, ws, parsed.data as PricingSettings);
    revalidatePath("/pricing", "layout");
    return { ok: true, message: "Fee tables saved." };
  });
}

export async function resetPricingSettingsAction(): Promise<ActionResult> {
  return withWriteAccess(async ({ ws, supabase }) => {
    await resetPricingSettings(supabase, ws);
    revalidatePath("/pricing", "layout");
    return { ok: true, message: "Back to the default (assumed) rates." };
  });
}

export async function saveCostsAction(input: unknown): Promise<ActionResult> {
  const parsed = saveCostsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    await saveCosts(supabase, ws, parsed.data);
    revalidatePath("/pricing", "layout");
    return { ok: true, message: "Costs saved." };
  });
}

export async function addCompetitorAction(input: unknown): Promise<ActionResult> {
  const parsed = addCompetitorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    await addCompetitor(supabase, ws, parsed.data);
    revalidatePath("/pricing", "layout");
    return { ok: true, message: "Competitor price added." };
  });
}

export async function deleteCompetitorAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid competitor price." };
  return withWriteAccess(async ({ ws, supabase }) => {
    await deleteCompetitor(supabase, ws, parsed.data);
    revalidatePath("/pricing", "layout");
    return { ok: true, message: "Removed." };
  });
}

export async function importPricingSheetAction(input: unknown): Promise<ActionResult<ImportResult>> {
  const parsed = importPricingSheetSchema.safeParse(input);
  if (!parsed.success) {
    const i = parsed.error.issues[0];
    const row = i && typeof i.path[1] === "number" ? ` (row ${i.path[1] + 1} of the ${String(i.path[0])})` : "";
    return { ok: false, error: `${firstIssue(parsed.error.issues)}${row}` };
  }
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await importPricingSheet(supabase, ws, parsed.data);
    revalidatePath("/pricing", "layout");
    return { ok: true, data: result };
  });
}

export async function writePositioningReportAction(runId: string): Promise<ActionResult<{ reused: boolean }>> {
  const parsed = uuidSchema.safeParse(runId);
  if (!parsed.success) return { ok: false, error: "Invalid analysis." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await generatePositioningReport(supabase, ws, parsed.data);
    if (!result.reused) {
      await logActivity(supabase, ws, { entityType: "organization", entityId: ws.organization.id, action: "pricing_report", summary: "Wrote a competitive positioning report" });
    }
    revalidatePath(`/pricing/${parsed.data}`);
    return { ok: true, data: result, message: result.reused ? "The report is already up to date." : "Report written." };
  });
}
