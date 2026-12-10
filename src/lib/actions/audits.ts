"use server";

import { revalidatePath } from "next/cache";
import { auditRequestSchema } from "@/lib/validation/audit";
import { fieldErrorsOf, uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { cancelAuditJob, createAuditJob } from "@/lib/services/audits";
import { logActivity } from "@/lib/services/activity";
import { formToObject, withWriteAccess } from "./shared";

export async function requestAuditAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = auditRequestSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };

  return withWriteAccess(async ({ ws, supabase }) => {
    const job = await createAuditJob(supabase, ws, parsed.data);
    await logActivity(supabase, ws, {
      entityType: "audit_job",
      entityId: job.id,
      action: "queued",
      summary: `Queued a brand health audit for ${job.brandName}`,
    });
    revalidatePath("/audits");
    revalidatePath("/dashboard");
    return { ok: true, message: `Audit queued for ${job.brandName}.` };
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
