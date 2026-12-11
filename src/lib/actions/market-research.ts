"use server";

import { revalidatePath } from "next/cache";
import { importResearchSchema, researchBriefSchema } from "@/lib/validation/market-research";
import { fieldErrorsOf, uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { deleteResearchUpload, generateMarketResearch, importResearchFile, saveResearchBrief } from "@/lib/services/market-research";
import { logActivity } from "@/lib/services/activity";
import { RESEARCH_UPLOAD_KIND_LABELS, researchMarketplaceLabel } from "@/lib/domain/market-research";
import { withWriteAccess } from "./shared";

function firstIssue(issues: { message: string; path: PropertyKey[] }[]) {
  const i = issues[0];
  if (!i) return "Some values are invalid.";
  const row = i.path[0] === "lines" && typeof i.path[1] === "number" ? ` (line ${i.path[1] + 1} of the file's data)` : "";
  return `${i.message}${row}`;
}

export async function saveResearchBriefAction(input: unknown): Promise<ActionResult> {
  const parsed = researchBriefSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues), fieldErrors: fieldErrorsOf(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    await saveResearchBrief(supabase, ws, parsed.data);
    revalidatePath("/research", "layout");
    return { ok: true, message: "Research brief saved." };
  });
}

export async function importResearchFileAction(input: unknown): Promise<ActionResult<{ lines: number }>> {
  const parsed = importResearchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error.issues) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await importResearchFile(supabase, ws, parsed.data);
    await logActivity(supabase, ws, {
      entityType: "brand",
      entityId: parsed.data.brand_id,
      action: "research_upload",
      summary: `Uploaded ${RESEARCH_UPLOAD_KIND_LABELS[parsed.data.kind].toLowerCase()} for ${researchMarketplaceLabel(parsed.data.marketplace)} (${parsed.data.file_name})`.slice(0, 300),
    });
    revalidatePath("/research", "layout");
    return { ok: true, data: result };
  });
}

export async function deleteResearchUploadAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid file." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const brandId = await deleteResearchUpload(supabase, ws, parsed.data);
    revalidatePath(`/research/${brandId}`);
    return { ok: true, message: "File removed." };
  });
}

export async function writeMarketResearchAction(brandId: string): Promise<ActionResult<{ reused: boolean; sources: number }>> {
  const parsed = uuidSchema.safeParse(brandId);
  if (!parsed.success) return { ok: false, error: "Invalid brand." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await generateMarketResearch(supabase, ws, parsed.data);
    if (!result.reused) {
      await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data, action: "market_research", summary: "Wrote a market research report" });
    }
    revalidatePath(`/research/${parsed.data}`);
    return {
      ok: true,
      data: result,
      message: result.reused ? "The report is already up to date." : result.sources ? `Report written, with ${result.sources} web sources.` : "Report written.",
    };
  });
}
