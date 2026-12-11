// Audit job rules shared by the server and the UI.

/** A run longer than this is treated as stalled (the server limit is 5 minutes). */
export const STALE_RUN_MS = 7 * 60_000;

type JobLike = { status: string; started_at: string | null };

export function isStalledRun(job: JobLike, now = Date.now()): boolean {
  return job.status === "running" && !!job.started_at && now - new Date(job.started_at).getTime() > STALE_RUN_MS;
}

/** Whether an admin may start (or retry) this job. */
export function canRunAudit(job: JobLike, now = Date.now()): boolean {
  return job.status === "queued" || job.status === "failed" || isStalledRun(job, now);
}
