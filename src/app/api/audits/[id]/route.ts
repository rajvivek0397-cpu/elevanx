import { createClient } from "@/lib/supabase/server";
import { getAuditJob } from "@/lib/services/audits";
import { isStalledRun } from "@/lib/domain/audits";
import { uuidSchema } from "@/lib/validation/shared";
import { json, jsonError, serviceErrorResponse, staffOrError } from "@/lib/api/audits";

// GET /api/audits/:id → status, stage and progress of an audit.
// status: queued | running | completed | failed | cancelled
// stage (while running): crawling | checking | analysing | scoring | saving
// review_status (when completed): pending | approved | rejected
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return jsonError("Not found.", 404);
  const auth = await staffOrError(false);
  if (auth.error) return auth.error;
  try {
    const job = await getAuditJob(await createClient(), auth.ws, id);
    if (!job) return jsonError("Not found.", 404);
    return json({
      id: job.id,
      brand_id: job.brand_id,
      brand: job.brands?.name ?? null,
      website_url: job.website_url,
      audit_type: job.audit_type,
      status: job.status,
      stalled: isStalledRun(job),
      stage: job.stage,
      progress: job.progress,
      review_status: job.review_status,
      overall_score: job.overall_score,
      error: job.error_message,
      created_at: job.created_at,
      started_at: job.started_at,
      completed_at: job.completed_at,
      report_url: job.status === "completed" ? `/api/audits/${job.id}/report` : null,
    });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
