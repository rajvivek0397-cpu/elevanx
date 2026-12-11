"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { auditFieldErrors, auditRequestFromForm, auditRequestSchema } from "@/lib/validation/audit";
import { uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { cancelAuditJob, createAuditJob } from "@/lib/services/audits";
import { logActivity } from "@/lib/services/activity";
import { getAuditEngineConfig, type AuditEngineConfig } from "@/lib/audit-engine/config";
import { claimAuditJob, executeAuditJob } from "@/lib/audit-engine/run";
import type { Workspace } from "@/lib/auth/session";
import type { ServerSupabase } from "@/lib/supabase/server";
import { AUDIT_TYPE_LABELS } from "@/lib/validation/audit-report";
import { withWriteAccess } from "./shared";

/** Claims the job, then runs the audit after the response is sent. */
async function startRun(supabase: ServerSupabase, ws: Workspace, jobId: string, config: AuditEngineConfig) {
  const job = await claimAuditJob(supabase, ws, jobId);
  after(async () => {
    await executeAuditJob(supabase, ws, jobId, config);
  });
  return job;
}

export async function requestAuditAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = auditRequestSchema.safeParse(auditRequestFromForm(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: auditFieldErrors(parsed.error) };

  return withWriteAccess(async ({ ws, supabase }) => {
    const job = await createAuditJob(supabase, ws, parsed.data);
    await logActivity(supabase, ws, {
      entityType: "audit_job",
      entityId: job.id,
      action: "queued",
      summary: `Queued a ${AUDIT_TYPE_LABELS[parsed.data.audit_type].toLowerCase()} audit for ${job.brandName}`,
    });
    const config = getAuditEngineConfig();
    if (config) await startRun(supabase, ws, job.id, config);
    revalidatePath("/audits");
    revalidatePath("/dashboard");
    return {
      ok: true,
      message: config
        ? `Audit started for ${job.brandName}. It usually takes one to three minutes.`
        : `Audit queued for ${job.brandName}. It will run once the AI key is configured.`,
    };
  });
}

export async function runAuditAction(jobId: string): Promise<ActionResult> {
  const id = uuidSchema.safeParse(jobId);
  if (!id.success) return { ok: false, error: "Invalid audit job." };
  const config = getAuditEngineConfig();
  if (!config) return { ok: false, error: "The audit engine is not configured. Add ANTHROPIC_API_KEY to the server environment." };

  return withWriteAccess(async ({ ws, supabase }) => {
    const job = await startRun(supabase, ws, id.data, config);
    await logActivity(supabase, ws, { entityType: "audit_job", entityId: job.id, action: "started", summary: `Started the brand health audit for ${job.brandName}` });
    revalidatePath("/audits");
    revalidatePath(`/audits/${job.id}`);
    return { ok: true, message: "Audit started." };
  });
}

export async function cancelAuditAction(jobId: string): Promise<ActionResult> {
  const id = uuidSchema.safeParse(jobId);
  if (!id.success) return { ok: false, error: "Invalid audit job." };

  return withWriteAccess(async ({ ws, supabase }) => {
    const job = await cancelAuditJob(supabase, ws, id.data);
    await logActivity(supabase, ws, { entityType: "audit_job", entityId: job.id, action: "cancelled", summary: `Cancelled the audit for ${job.brandName}` });
    revalidatePath("/audits");
    return { ok: true, message: "Audit cancelled." };
  });
}
