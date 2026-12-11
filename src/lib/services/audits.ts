import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { AuditRequest } from "@/lib/validation/audit";
import { ServiceError, toServiceError } from "./errors";

export async function listAuditJobs(supabase: ServerSupabase, ws: Workspace, limit = 50) {
  const { data, error } = await supabase
    .from("audit_jobs")
    .select("id, brand_id, website_url, status, error_message, created_at, started_at, completed_at, brands ( name )")
    .eq("organization_id", ws.organization.id)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw toServiceError(error, "load audit jobs");
  return data;
}

export async function createAuditJob(supabase: ServerSupabase, ws: Workspace, input: AuditRequest) {
  const { data: brand, error: brandError } = await supabase
    .from("brands")
    .select("id, name")
    .eq("organization_id", ws.organization.id)
    .eq("id", input.brand_id)
    .maybeSingle();
  if (brandError) throw toServiceError(brandError, "check the brand");
  if (!brand) throw new ServiceError("That brand was not found in your organization.");

  const { count, error: activeError } = await supabase
    .from("audit_jobs")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", input.brand_id)
    .in("status", ["queued", "running"]);
  if (activeError) throw toServiceError(activeError, "check existing audits");
  if ((count ?? 0) > 0) throw new ServiceError(`${brand.name} already has an audit queued or running.`);

  const { data, error } = await supabase
    .from("audit_jobs")
    .insert({
      organization_id: ws.organization.id,
      brand_id: input.brand_id,
      website_url: input.website_url,
      requested_by: ws.user.id,
      status: "queued",
    })
    .select("id")
    .single();
  if (error) throw toServiceError(error, "queue the audit");
  return { id: data.id, brandName: brand.name };
}

export async function cancelAuditJob(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase
    .from("audit_jobs")
    .update({ status: "cancelled", completed_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .eq("status", "queued")
    .select("id, brands ( name )")
    .maybeSingle();
  if (error) throw toServiceError(error, "cancel the audit");
  if (!data) throw new ServiceError("Only queued audits can be cancelled.");
  return { id: data.id, brandName: data.brands?.name ?? "brand" };
}

/** Exact job counts per status for the workspace (not limited like the list). */
export async function countAuditJobsByStatus(supabase: ServerSupabase, ws: Workspace) {
  const statuses = ["queued", "running", "completed"] as const;
  const count = async (status?: (typeof statuses)[number]) => {
    let query = supabase.from("audit_jobs").select("id", { count: "exact", head: true }).eq("organization_id", ws.organization.id);
    if (status) query = query.eq("status", status);
    const { count: n, error } = await query;
    if (error) throw toServiceError(error, "count audit jobs");
    return n ?? 0;
  };
  const [total, queued, running, completed] = await Promise.all([count(), ...statuses.map((s) => count(s))]);
  return { total, queued, running, completed };
}
