import "server-only";
import { getWorkspace, getCurrentUser } from "@/lib/auth/session";
import { ServiceError } from "@/lib/services/errors";

// Small helpers for the JSON audit endpoints under /api/audits. They use the
// same signed-in session (cookie) and Row Level Security as the pages.

export const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });
export const jsonError = (message: string, status: number) => json({ error: message }, status);

/**
 * Blocks cross-site POSTs: a browser always sends Origin on a POST, and it
 * must be this site. Requests without an Origin (scripts, curl) still need
 * the session cookie.
 */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Staff of the active organization, or an error response. */
export async function staffOrError(write: boolean) {
  const ws = await getWorkspace();
  if (!ws) return { error: jsonError((await getCurrentUser()) ? "Agency staff only." : "Please sign in.", (await getCurrentUser()) ? 403 : 401) };
  if (write && !ws.canWrite) return { error: jsonError("Your role is read-only in this organization.", 403) };
  return { ws };
}

export function serviceErrorResponse(err: unknown) {
  if (err instanceof ServiceError) return jsonError(err.message, 400);
  console.error("[api audits]", err);
  return jsonError("Something went wrong.", 500);
}
