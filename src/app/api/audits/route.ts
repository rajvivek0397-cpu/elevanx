import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAuditJob } from "@/lib/services/audits";
import { logActivity } from "@/lib/services/activity";
import { getAuditEngineConfig } from "@/lib/audit-engine/config";
import { startRun } from "@/lib/audit-engine/start";
import { auditRequestSchema } from "@/lib/validation/audit";
import { json, jsonError, sameOrigin, serviceErrorResponse, staffOrError } from "@/lib/api/audits";

// POST /api/audits  { brand_id, website_url, audit_type?: "basic" | "advanced" }
// Starts a website audit. Answers at once with the audit id; the audit runs
// on the server afterwards. Follow it with GET /api/audits/:id.
export const maxDuration = 300;

export async function POST(request: Request) {
  if (!sameOrigin(request)) return jsonError("Cross-site requests are not allowed.", 403);
  const auth = await staffOrError(true);
  if (auth.error) return auth.error;
  const ws = auth.ws;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Send a JSON body.", 400);
  }
  const parsed = auditRequestSchema.safeParse(body);
  if (!parsed.success) return json({ error: "Invalid request.", issues: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })) }, 400);

  try {
    const supabase = await createClient();
    const job = await createAuditJob(supabase, ws, parsed.data);
    await logActivity(supabase, ws, { entityType: "audit_job", entityId: job.id, action: "queued", summary: `Queued an audit for ${job.brandName} (API)` });
    const config = getAuditEngineConfig();
    if (config) await startRun(supabase, ws, job.id, config);
    revalidatePath("/audits");
    return json({ id: job.id, status: config ? "running" : "queued", status_url: `/api/audits/${job.id}` }, 202);
  } catch (err) {
    return serviceErrorResponse(err);
  }
}
