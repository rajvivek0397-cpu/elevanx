import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Enums } from "@/types/database";

type ActivityInput = {
  entityType: Enums<"activity_entity">;
  entityId?: string | null;
  action: string;
  summary: string;
};

/** Appends to the organization's activity log. Never blocks the main action. */
export async function logActivity(supabase: ServerSupabase, ws: Workspace, input: ActivityInput) {
  const { error } = await supabase.from("activity_log").insert({
    organization_id: ws.organization.id,
    actor_id: ws.user.id,
    entity_type: input.entityType,
    entity_id: input.entityId ?? null,
    action: input.action,
    summary: input.summary.slice(0, 300),
  });
  if (error) console.error("[activity_log]", error.message);
}

export async function listRecentActivity(supabase: ServerSupabase, ws: Workspace, limit = 10) {
  const { data, error } = await supabase
    .from("activity_log")
    .select("id, entity_type, entity_id, action, summary, created_at, actor_id")
    .eq("organization_id", ws.organization.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Could not load activity: ${error.message}`);
  return data;
}
