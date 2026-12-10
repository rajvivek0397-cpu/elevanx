import "server-only";
import { getWorkspace, type Workspace } from "@/lib/auth/session";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { ServiceError } from "@/lib/services/errors";
import type { ActionResult } from "@/lib/validation/shared";

type Ctx = { ws: Workspace; supabase: ServerSupabase };

/**
 * Runs a mutation for a signed-in staff member of the active organization.
 * Re-checks the session on every call (never trusts the client) and turns
 * known errors into messages for the form.
 */
export async function withWriteAccess<T>(fn: (ctx: Ctx) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  const ws = await getWorkspace();
  if (!ws) return { ok: false, error: "Your session has expired. Please sign in again." };
  if (!ws.canWrite) return { ok: false, error: "Your role is read-only in this organization." };
  try {
    return await fn({ ws, supabase: await createClient() });
  } catch (err) {
    if (err instanceof ServiceError) return { ok: false, error: err.message };
    console.error("[action]", err);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export function formToObject(formData: FormData) {
  const obj: Record<string, FormDataEntryValue> = {};
  for (const [k, v] of formData.entries()) if (!k.startsWith("$ACTION")) obj[k] = v;
  return obj;
}
