import { getCurrentUser, getWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listAuditFindings, listAuditScores } from "@/lib/services/audits";
import { uuidSchema } from "@/lib/validation/shared";
import { json, jsonError, serviceErrorResponse } from "@/lib/api/audits";

// GET /api/audits/:id/report → the finished report with its category scores
// and findings. Agency staff can read any audit of their organization.
// A brand's client login can read it only once it is approved, and never
// sees rejected findings (enforced by Row Level Security).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return jsonError("Not found.", 404);
  if (!(await getCurrentUser())) return jsonError("Please sign in.", 401);
  try {
    const supabase = await createClient();
    const ws = await getWorkspace();
    let query = supabase.from("audit_jobs").select("id, brand_id, audit_type, status, review_status, overall_score, report, completed_at").eq("id", id);
    if (ws) query = query.eq("organization_id", ws.organization.id);
    const { data: job, error } = await query.maybeSingle();
    if (error) throw error;
    if (!job) return jsonError("Not found, or not approved yet.", 404);
    if (job.status !== "completed") return jsonError("This audit has not finished.", 409);
    const [scores, findings] = await Promise.all([listAuditScores(supabase, id), listAuditFindings(supabase, id)]);
    return json({
      id: job.id,
      brand_id: job.brand_id,
      audit_type: job.audit_type,
      review_status: job.review_status,
      overall_score: job.overall_score,
      completed_at: job.completed_at,
      scores,
      findings: ws ? findings : findings.map((f) => ({ ...f, review_status: undefined, edited: undefined })),
      report: job.report,
    });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
