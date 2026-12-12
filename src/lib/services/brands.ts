import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { BrandInput } from "@/lib/validation/brand";
import type { Enums, Tables } from "@/types/database";
import { ServiceError, isSchemaError, toServiceError } from "./errors";
import { FILES_BUCKET } from "./client-collab";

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
  const [products, audits, openTasks] = await Promise.all([
    supabase.from("products").select("id", { count: "exact", head: true }).eq("organization_id", org).eq("brand_id", brandId),
    supabase
      .from("audit_jobs")
      .select("id, status, website_url, overall_score, created_at")
      .eq("organization_id", org)
      .eq("brand_id", brandId)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("tasks")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org)
      .eq("brand_id", brandId)
      .neq("status", "done"),
  ]);
  for (const r of [products, audits, openTasks]) if (r.error) throw toServiceError(r.error, "load the brand summary");
  return {
    productCount: products.count ?? 0,
    audits: audits.data ?? [],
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

export type BrandDeletePreview = { products: number; audits: number; tasks: number; files: number; clientUsers: number };

/** Counts the main things that are removed along with a brand, for the confirm dialog. */
export async function getBrandDeletePreview(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<BrandDeletePreview> {
  const org = ws.organization.id;
  const count = (table: "products" | "audit_jobs" | "tasks" | "uploaded_files" | "brand_members") =>
    supabase.from(table).select("brand_id", { count: "exact", head: true }).eq("organization_id", org).eq("brand_id", brandId);
  const results = await Promise.all([count("products"), count("audit_jobs"), count("tasks"), count("uploaded_files"), count("brand_members")]);
  // Tables from a migration that isn't applied yet just count as empty.
  for (const r of results) if (r.error && !isSchemaError(r.error)) throw toServiceError(r.error, "check what is linked to the brand");
  const [products, audits, tasks, files, clientUsers] = results.map((r) => r.count ?? 0);
  return { products, audits, tasks, files, clientUsers };
}

/**
 * Deletes a brand. The database removes everything that belongs to it
 * (products, audits, tasks, agent reports and uploads, client access,
 * uploaded file records...) through ON DELETE CASCADE. Here we also remove
 * the uploaded files themselves from storage, and unlink any sales prospect
 * that was converted into this brand. RLS only lets owners and admins delete
 * brands; a blocked delete matches no row, so it reads as "not found".
 */
export async function deleteBrand(supabase: ServerSupabase, ws: Workspace, id: string) {
  const org = ws.organization.id;
  const { data: brand, error: loadError } = await supabase.from("brands").select("id, name").eq("organization_id", org).eq("id", id).maybeSingle();
  if (loadError) throw toServiceError(loadError, "load the brand");
  if (!brand) throw new ServiceError("Brand not found.");

  // Storage files must go first: the storage delete policy checks the brand still exists.
  const { data: files, error: filesError } = await supabase.from("uploaded_files").select("storage_path").eq("organization_id", org).eq("brand_id", id);
  if (filesError && !isSchemaError(filesError)) throw toServiceError(filesError, "load the brand's files");
  const paths = (files ?? []).map((f) => f.storage_path);
  for (let i = 0; i < paths.length; i += 100) {
    const removed = await supabase.storage.from(FILES_BUCKET).remove(paths.slice(i, i + 100));
    if (removed.error) console.error("[delete brand files]", removed.error.message);
  }

  const { data, error } = await supabase.from("brands").delete().eq("organization_id", org).eq("id", id).select("id, name").maybeSingle();
  if (error) throw toServiceError(error, "delete the brand");
  if (!data) throw new ServiceError("You don't have permission to delete this brand.");

  // sales_prospects.brand_id has no foreign key, so clear it by hand. Lets the prospect be added again.
  const unlink = await supabase.from("sales_prospects").update({ brand_id: null }).eq("organization_id", org).eq("brand_id", id);
  if (unlink.error) console.error("[delete brand] unlink prospect", unlink.error.message);
  return data;
}

/** Escapes % and _ so user search text is matched literally. */
export function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
