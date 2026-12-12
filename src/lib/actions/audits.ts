"use server";

import { revalidatePath } from "next/cache";
import { auditFieldErrors, auditRequestFromForm, auditRequestSchema } from "@/lib/validation/audit";
import { uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { cancelAuditJob, createAuditJob, reviewAuditJob, updateAuditFinding } from "@/lib/services/audits";
import { findingEditSchema } from "@/lib/validation/website-audit";
import { logActivity } from "@/lib/services/activity";
import { getAuditEngineConfig } from "@/lib/audit-engine/config";
import { startRun } from "@/lib/audit-engine/start";
import { AUDIT_TYPE_LABELS } from "@/lib/validation/audit-report";
import { withWriteAccess } from "./shared";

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

/** Approve a finished audit for the client portal, reject it, or reopen it for review. */
export async function reviewAuditAction(jobId: string, decision: "approved" | "rejected" | "pending", note?: string): Promise<ActionResult> {
  const id = uuidSchema.safeParse(jobId);
  if (!id.success) return { ok: false, error: "Invalid audit job." };
  if (!["approved", "rejected", "pending"].includes(decision)) return { ok: false, error: "Invalid decision." };
  const cleanNote = note?.trim().slice(0, 1000) || null;

  return withWriteAccess(async ({ ws, supabase }) => {
    const job = await reviewAuditJob(supabase, ws, id.data, decision, cleanNote);
    const verb = decision === "approved" ? "Approved" : decision === "rejected" ? "Rejected" : "Reopened";
    await logActivity(supabase, ws, {
      entityType: "audit_job",
      entityId: job.id,
      action: decision === "pending" ? "reopened" : decision,
      summary: `${verb} the audit for ${job.brandName}${decision === "approved" ? "; the client can now see it" : ""}`,
    });
    revalidatePath(`/audits/${job.id}`);
    revalidatePath("/audits");
    revalidatePath(`/portal/${job.brandId}/work`);
    return { ok: true, message: decision === "approved" ? "Approved. The client can now see this report in their portal." : decision === "rejected" ? "Rejected. The client will not see this report." : "Back in review. The client can no longer see it." };
  });
}

export async function editFindingAction(findingId: string, _prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const id = uuidSchema.safeParse(findingId);
  if (!id.success) return { ok: false, error: "Invalid finding." };
  const parsed = findingEditSchema.safeParse({
    title: formData.get("title"),
    severity: formData.get("severity"),
    business_impact: formData.get("business_impact") ?? "",
    recommendation: formData.get("recommendation") ?? "",
  });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the fields." };

  return withWriteAccess(async ({ ws, supabase }) => {
    const f = await updateAuditFinding(supabase, ws, id.data, {
      title: parsed.data.title,
      severity: parsed.data.severity,
      business_impact: parsed.data.business_impact || null,
      recommendation: parsed.data.recommendation || null,
    });
    revalidatePath(`/audits/${f.audit_id}`);
    return { ok: true, message: "Finding saved." };
  });
}

/** Hide a finding from the client (rejected) or bring it back (pending). */
export async function setFindingReviewAction(findingId: string, status: "rejected" | "pending"): Promise<ActionResult> {
  const id = uuidSchema.safeParse(findingId);
  if (!id.success || !["rejected", "pending"].includes(status)) return { ok: false, error: "Invalid finding." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const f = await updateAuditFinding(supabase, ws, id.data, { review_status: status });
    revalidatePath(`/audits/${f.audit_id}`);
    return { ok: true, message: status === "rejected" ? "Finding hidden from the client." : "Finding restored." };
  });
}
