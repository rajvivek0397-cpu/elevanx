import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { reviewAuditJob } from "@/lib/services/audits";
import { logActivity } from "@/lib/services/activity";
import { uuidSchema } from "@/lib/validation/shared";
import { json, jsonError, sameOrigin, serviceErrorResponse, staffOrError } from "@/lib/api/audits";

// POST /api/audits/:id/approve  { note?: string }
// Approves a finished audit so the brand's client logins can see it.
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return jsonError("Not found.", 404);
  if (!sameOrigin(request)) return jsonError("Cross-site requests are not allowed.", 403);
  const auth = await staffOrError(true);
  if (auth.error) return auth.error;
  let note: string | null = null;
  try {
    const body = (await request.json().catch(() => ({}))) as { note?: unknown };
    note = typeof body.note === "string" ? body.note.trim().slice(0, 1000) || null : null;
  } catch {
    note = null;
  }
  try {
    const supabase = await createClient();
    const job = await reviewAuditJob(supabase, auth.ws, id, "approved", note);
    await logActivity(supabase, auth.ws, { entityType: "audit_job", entityId: job.id, action: "approved", summary: `Approved the audit for ${job.brandName}; the client can now see it` });
    revalidatePath(`/audits/${job.id}`);
    return json({ id: job.id, review_status: "approved" });
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
