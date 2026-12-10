import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Enums } from "@/types/database";
import { ServiceError, toServiceError } from "./errors";

export async function listTasks(
  supabase: ServerSupabase,
  ws: Workspace,
  filter: { brandId?: string; openOnly?: boolean; limit?: number } = {},
) {
  let query = supabase
    .from("tasks")
    .select("id, title, status, due_date, brand_id, created_at, brands ( name )")
    .eq("organization_id", ws.organization.id)
    .order("status", { ascending: true })
    .order("due_date", { ascending: true, nullsFirst: false })
    .limit(filter.limit ?? 50);
  if (filter.brandId) query = query.eq("brand_id", filter.brandId);
  if (filter.openOnly) query = query.neq("status", "done");
  const { data, error } = await query;
  if (error) throw toServiceError(error, "load tasks");
  return data;
}

export async function createTask(
  supabase: ServerSupabase,
  ws: Workspace,
  input: { title: string; brand_id?: string; due_date?: string },
) {
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      organization_id: ws.organization.id,
      brand_id: input.brand_id ?? null,
      title: input.title,
      due_date: input.due_date ?? null,
      created_by: ws.user.id,
    })
    .select("id, title")
    .single();
  if (error) throw toServiceError(error, "add the task");
  return data;
}

export async function setTaskStatus(
  supabase: ServerSupabase,
  ws: Workspace,
  id: string,
  status: Enums<"task_status">,
) {
  const { data, error } = await supabase
    .from("tasks")
    .update({ status, completed_at: status === "done" ? new Date().toISOString() : null })
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .select("id, title, brand_id")
    .maybeSingle();
  if (error) throw toServiceError(error, "update the task");
  if (!data) throw new ServiceError("Task not found.");
  return data;
}
