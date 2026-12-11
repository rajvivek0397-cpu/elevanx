import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { BrandInput } from "@/lib/validation/brand";
import type { Enums, Tables } from "@/types/database";
import { ServiceError, toServiceError } from "./errors";

export type Brand = Tables<"brands">;

const toRow = (input: BrandInput) => ({
  name: input.name,
  website_url: input.website_url ?? null,
  category: input.category,
  country: input.country,
  contact_name: input.contact_name ?? null,
  contact_email: input.contact_email ?? null,
  contact_phone: input.contact_phone ?? null,
  onboarding_status: input.onboarding_status,
  notes: input.notes ?? null,
});

export async function listBrands(
  supabase: ServerSupabase,
  ws: Workspace,
  filter: { q?: string; statuses?: Enums<"onboarding_status">[] } = {},
) {
  let query = supabase
    .from("brands")
    .select("*")
    .eq("organization_id", ws.organization.id)
    .order("created_at", { ascending: false });
  if (filter.q) query = query.ilike("name", `%${escapeLike(filter.q)}%`);
  if (filter.statuses?.length) query = query.in("onboarding_status", filter.statuses);
  const { data, error } = await query;
  if (error) throw toServiceError(error, "load brands");
  return data;
}

export async function listBrandOptions(supabase: ServerSupabase, ws: Workspace) {
  const { data, error } = await supabase
    .from("brands")
    .select("id, name, website_url")
    .eq("organization_id", ws.organization.id)
    .order("name");
  if (error) throw toServiceError(error, "load brands");
  return data;
}

export async function getBrand(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase
    .from("brands")
    .select("*")
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  return data;
}

export async function getBrandSummary(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const org = ws.organization.id;
  const [products, audits, auditTotal, taskTotal, openTasks] = await Promise.all([
    supabase.from("products").select("id", { count: "exact", head: true }).eq("organization_id", org).eq("brand_id", brandId),
    supabase
      .from("audit_jobs")
      .select("id, status, website_url, overall_score, created_at")
      .eq("organization_id", org)
      .eq("brand_id", brandId)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase.from("audit_jobs").select("id", { count: "exact", head: true }).eq("organization_id", org).eq("brand_id", brandId),
    supabase.from("tasks").select("id", { count: "exact", head: true }).eq("organization_id", org).eq("brand_id", brandId),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org)
      .eq("brand_id", brandId)
      .neq("status", "done"),
  ]);
  for (const r of [products, audits, auditTotal, taskTotal, openTasks]) if (r.error) throw toServiceError(r.error, "load the brand summary");
  return {
    productCount: products.count ?? 0,
    audits: audits.data ?? [],
    auditCount: auditTotal.count ?? 0,
    taskCount: taskTotal.count ?? 0,
    openTaskCount: openTasks.count ?? 0,
  };
}

export async function createBrand(supabase: ServerSupabase, ws: Workspace, input: BrandInput) {
  const { data, error } = await supabase
    .from("brands")
    .insert({ ...toRow(input), organization_id: ws.organization.id, created_by: ws.user.id })
    .select("id, name")
    .single();
  if (error) throw toServiceError(error, "add the brand");
  return data;
}

export async function updateBrand(supabase: ServerSupabase, ws: Workspace, id: string, input: BrandInput) {
  const { data, error } = await supabase
    .from("brands")
    .update(toRow(input))
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .select("id, name")
    .single();
  if (error) throw toServiceError(error, "update the brand");
  return data;
}

export async function updateBrandStatus(
  supabase: ServerSupabase,
  ws: Workspace,
  id: string,
  status: Enums<"onboarding_status">,
) {
  const { data, error } = await supabase
    .from("brands")
    .update({ onboarding_status: status })
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .select("id, name")
    .single();
  if (error) throw toServiceError(error, "update the onboarding status");
  return data;
}

/**
 * Deletes a brand. The database removes its products, CSV import history,
 * audits and tasks with it (ON DELETE CASCADE). RLS only lets owners and
 * admins delete brands; a blocked delete matches no row, so it reads as
 * "not found" here.
 */
export async function deleteBrand(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase
    .from("brands")
    .delete()
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .select("id, name")
    .maybeSingle();
  if (error) throw toServiceError(error, "delete the brand");
  if (!data) throw new ServiceError("Brand not found, or you don't have permission to delete it.");
  return data;
}

/** Escapes % and _ so user search text is matched literally. */
export function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
