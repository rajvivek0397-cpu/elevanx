"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fieldErrorsOf, uuidSchema, type ActionResult } from "@/lib/validation/shared";
import {
  activityInputSchema,
  addSuggestionsSchema,
  draftEmailsSchema,
  emailEditSchema,
  findBrandsSchema,
  importRowsSchema,
  markSentSchema,
  pipelineUpdateSchema,
  prospectInputSchema,
  prospectUpdateSchema,
  type SuggestedProspect,
} from "@/lib/validation/sales";
import {
  addActivity,
  addSuggestedProspects,
  claimProspectAudit,
  convertToBrand,
  createProspect,
  deleteProspect,
  draftEmails,
  importProspects,
  markEmailSent,
  markNoWebsite,
  runProspectAudit,
  skipEmail,
  suggestProspects,
  updateEmail,
  updatePipeline,
  updateProspect,
} from "@/lib/services/sales";
import { logActivity } from "@/lib/services/activity";
import { getAuditEngineConfig } from "@/lib/audit-engine/config";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { BRAND_CATEGORIES } from "@/lib/domain/constants";
import { withWriteAccess } from "./shared";

const firstIssue = (error: z.ZodError) => error.issues[0]?.message ?? "Some values are invalid.";

export async function createProspectAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = prospectInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const p = await createProspect(supabase, ws, parsed.data);
    await logActivity(supabase, ws, { entityType: "organization", entityId: null, action: "sales_prospect", summary: `Added ${p.company_name} to the sales pipeline` });
    revalidatePath("/sales");
    return { ok: true, data: { id: p.id }, message: `${p.company_name} added.` };
  });
}

export async function updateProspectAction(input: unknown): Promise<ActionResult> {
  const parsed = prospectUpdateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const { id, ...fields } = parsed.data;
  return withWriteAccess(async ({ ws, supabase }) => {
    await updateProspect(supabase, ws, id, fields);
    revalidatePath("/sales", "layout");
    return { ok: true, message: "Details saved." };
  });
}

export async function deleteProspectAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid prospect." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const name = await deleteProspect(supabase, ws, parsed.data);
    revalidatePath("/sales");
    return { ok: true, message: `${name} removed from the pipeline.` };
  });
}

export async function importProspectsAction(input: unknown): Promise<ActionResult<{ added: number; skipped: number }>> {
  const parsed = importRowsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await importProspects(supabase, ws, parsed.data.rows);
    if (result.added)
      await logActivity(supabase, ws, { entityType: "organization", action: "sales_import", summary: `Imported ${result.added} prospects into the sales pipeline` });
    revalidatePath("/sales");
    return {
      ok: true,
      data: result,
      message: `${result.added} prospect${result.added === 1 ? "" : "s"} added${result.skipped ? `, ${result.skipped} skipped (already in the pipeline or repeated)` : ""}.`,
    };
  });
}

export async function findBrandsAction(input: unknown): Promise<ActionResult<{ prospects: SuggestedProspect[] }>> {
  const parsed = findBrandsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error), fieldErrors: fieldErrorsOf(parsed.error) };
  if (!isClaudeConfigured()) return { ok: false, error: "Claude is not set up. Add ANTHROPIC_API_KEY to the server settings to search the web for brands." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await suggestProspects(supabase, ws, parsed.data);
    return {
      ok: true,
      data: { prospects: result.prospects },
      message: result.prospects.length
        ? `Claude found ${result.prospects.length} brand${result.prospects.length === 1 ? "" : "s"}. Check each one, then add the ones you want.`
        : "Claude didn't find new brands with sources for this search. Try a broader category or another region.",
    };
  });
}

export async function addSuggestionsAction(input: unknown): Promise<ActionResult<{ added: number }>> {
  const parsed = addSuggestionsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await addSuggestedProspects(supabase, ws, parsed.data.prospects);
    revalidatePath("/sales");
    return { ok: true, data: { added: result.added }, message: `${result.added} brand${result.added === 1 ? "" : "s"} added to the pipeline.` };
  });
}

export async function updatePipelineAction(input: unknown): Promise<ActionResult> {
  const parsed = pipelineUpdateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error), fieldErrors: fieldErrorsOf(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await updatePipeline(supabase, ws, parsed.data);
    revalidatePath("/sales", "layout");
    return { ok: true, message: result.stoppedFollowUps ? "Saved. The follow-up emails still in draft were stopped." : "Saved." };
  });
}

export async function addActivityAction(input: unknown): Promise<ActionResult> {
  const parsed = activityInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    await addActivity(supabase, ws, parsed.data.prospect_id, parsed.data.kind, parsed.data.summary);
    revalidatePath(`/sales/${parsed.data.prospect_id}`);
    return { ok: true, message: "Added to the history." };
  });
}

/** Checks the website and writes the personalised audit after the response is sent. */
export async function runProspectAuditAction(id: string, hasWebsite: boolean): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid prospect." };
  return withWriteAccess(async ({ ws, supabase }) => {
    if (!hasWebsite) {
      await markNoWebsite(supabase, ws, parsed.data);
      revalidatePath(`/sales/${parsed.data}`);
      return { ok: true, message: "Saved: this brand has no website. Add one to its details if you find it." };
    }
    const prospect = await claimProspectAudit(supabase, ws, parsed.data);
    const config = getAuditEngineConfig();
    after(async () => {
      await runProspectAudit(supabase, ws, prospect.id, config);
    });
    revalidatePath(`/sales/${parsed.data}`);
    return {
      ok: true,
      message: config
        ? `Checking ${prospect.company_name}'s website and writing the audit. It usually takes one to three minutes.`
        : `Checking ${prospect.company_name}'s website. The written audit needs the Claude API key.`,
    };
  });
}

export async function draftEmailsAction(input: unknown): Promise<ActionResult<{ count: number }>> {
  const parsed = draftEmailsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error), fieldErrors: fieldErrorsOf(parsed.error) };
  if (!isClaudeConfigured()) return { ok: false, error: "Claude is not set up. Add ANTHROPIC_API_KEY to the server settings to draft emails." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await draftEmails(supabase, ws, parsed.data);
    revalidatePath("/sales", "layout");
    return { ok: true, data: result, message: `Claude drafted ${result.count} email${result.count === 1 ? "" : "s"}. Read and edit them before you send.` };
  });
}

export async function updateEmailAction(input: unknown): Promise<ActionResult> {
  const parsed = emailEditSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const prospectId = await updateEmail(supabase, ws, parsed.data);
    revalidatePath(`/sales/${prospectId}`);
    return { ok: true, message: "Email saved." };
  });
}

export async function markEmailSentAction(input: unknown): Promise<ActionResult> {
  const parsed = markSentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const { prospectId, next } = await markEmailSent(supabase, ws, parsed.data.id, parsed.data.sent_on);
    revalidatePath("/sales", "layout");
    revalidatePath(`/sales/${prospectId}`);
    return { ok: true, message: next ? `Marked as sent. The next follow-up is due on ${next.due_on}.` : "Marked as sent. No more follow-ups are drafted." };
  });
}

export async function skipEmailAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid email." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const prospectId = await skipEmail(supabase, ws, parsed.data);
    revalidatePath(`/sales/${prospectId}`);
    return { ok: true, message: "Email skipped." };
  });
}

export async function convertToBrandAction(input: unknown): Promise<ActionResult<{ brandId: string }>> {
  const parsed = z.object({ id: uuidSchema, category: z.enum(BRAND_CATEGORIES, { error: "Choose a category" }) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const brand = await convertToBrand(supabase, ws, parsed.data.id, parsed.data.category);
    await logActivity(supabase, ws, { entityType: "brand", entityId: brand.id, action: "created", summary: `Won ${brand.name} through the sales pipeline and added it as a brand` });
    revalidatePath("/sales", "layout");
    revalidatePath("/brands");
    return { ok: true, data: { brandId: brand.id }, message: `${brand.name} is now a brand.` };
  });
}
