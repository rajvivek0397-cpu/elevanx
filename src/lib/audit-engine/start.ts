import "server-only";
import { after } from "next/server";
import type { Workspace } from "@/lib/auth/session";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { AuditEngineConfig } from "./config";
import { claimAuditJob, executeAuditJob } from "./run";

/**
 * Claims the job, then runs the audit after the response is sent. The run
 * continues on the server even if the browser is closed (up to the page's
 * 5-minute limit); the job row keeps its stage and progress so any page or
 * GET /api/audits/:id can show where it is.
 */
export async function startRun(supabase: ServerSupabase, ws: Workspace, jobId: string, config: AuditEngineConfig) {
  const job = await claimAuditJob(supabase, ws, jobId);
  after(async () => {
    await executeAuditJob(supabase, ws, jobId, config);
  });
  return job;
}
