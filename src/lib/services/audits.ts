import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { AuditRequest } from "@/lib/validation/audit";
import type { Json } from "@/types/database";
import { ServiceError, toServiceError } from "./errors";

export async function listAuditJobs(supabase: ServerSupabase, ws: Workspace, limit = 50) {
  const { data, error } = await supabase
    .from("audit_jobs")
    .select("id, brand_id, website_url, status, audit_type, overall_score, error_message, created_at, started_at, completed_at, brands ( name )")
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

  if (input.audit_type === "advanced" || input.audit_type === "launch") {
    const [products, analyses] = await Promise.all([
      supabase.from("products").select("id", { count: "exact", head: true }).eq("organization_id", ws.organization.id).eq("brand_id", input.brand_id),
      supabase
        .from("product_intelligence_runs")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", ws.organization.id)
        .eq("brand_id", input.brand_id),
    ]);
    if (products.error) throw toServiceError(products.error, "check the catalogue");
    if (analyses.error) throw toServiceError(analyses.error, "check product analyses");
    if (input.audit_type === "advanced" && !products.count)
      throw new ServiceError(`An advanced audit compares the website with the catalogue, but ${brand.name} has no products yet. Import products or run a basic audit.`);
    if (input.audit_type === "launch" && !products.count && !analyses.count)
      throw new ServiceError(`A launch readiness audit needs ${brand.name}'s SKU list. Upload their SKU sheet in Product Intelligence, or import products, first.`);
  }

  const { data, error } = await supabase
    .from("audit_jobs")
    .insert({
      organization_id: ws.organization.id,
      brand_id: input.brand_id,
      website_url: input.audit_type === "launch" ? null : input.website_url,
      launch_inputs: input.audit_type === "launch" ? (input.launch as unknown as Json) : null,
      requested_by: ws.user.id,
      status: "queued",
      audit_type: input.audit_type,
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

/** One audit job with its report, scoped to the workspace. */
export async function getAuditJob(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase
    .from("audit_jobs")
    .select(
      "id, brand_id, website_url, status, audit_type, launch_inputs, overall_score, report, model, pages_analyzed, error_message, created_at, started_at, completed_at, brands ( name, category, country )",
    )
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the audit");
  return data;
}
