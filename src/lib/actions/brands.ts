"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { brandInputSchema, brandStatusUpdateSchema } from "@/lib/validation/brand";
import { fieldErrorsOf, uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { createBrand, deleteBrand, getBrandDeletePreview, type BrandDeletePreview, updateBrand, updateBrandStatus } from "@/lib/services/brands";
import { logActivity } from "@/lib/services/activity";
import { canDeleteBrands, onboardingLabel } from "@/lib/domain/constants";
import { formToObject, withWriteAccess } from "./shared";

export async function createBrandAction(
  _prev: ActionResult<{ id: string }> | null,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const parsed = brandInputSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };

  return withWriteAccess(async ({ ws, supabase }) => {
    const brand = await createBrand(supabase, ws, parsed.data);
    await logActivity(supabase, ws, { entityType: "brand", entityId: brand.id, action: "created", summary: `Added brand ${brand.name}` });
    revalidatePath("/brands");
    revalidatePath("/dashboard");
    return { ok: true, data: { id: brand.id }, message: `${brand.name} added.` };
  });
}

export async function updateBrandAction(
  brandId: string,
  _prev: ActionResult<{ id: string }> | null,
  formData: FormData,
): Promise<ActionResult<{ id: string }>> {
  const id = uuidSchema.safeParse(brandId);
  if (!id.success) return { ok: false, error: "Invalid brand." };
  const parsed = brandInputSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };

  return withWriteAccess(async ({ ws, supabase }) => {
    const brand = await updateBrand(supabase, ws, id.data, parsed.data);
    await logActivity(supabase, ws, { entityType: "brand", entityId: brand.id, action: "updated", summary: `Updated brand ${brand.name}` });
    revalidatePath("/brands");
    revalidatePath(`/brands/${brand.id}`);
    revalidatePath("/dashboard");
    return { ok: true, data: { id: brand.id }, message: "Brand updated." };
  });
}

export async function updateBrandStatusAction(input: { brandId: string; status: string }): Promise<ActionResult> {
  const parsed = brandStatusUpdateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid status." };

  return withWriteAccess(async ({ ws, supabase }) => {
    const brand = await updateBrandStatus(supabase, ws, parsed.data.brandId, parsed.data.status);
    await logActivity(supabase, ws, {
      entityType: "brand",
      entityId: brand.id,
      action: "status_changed",
      summary: `${brand.name} onboarding set to ${onboardingLabel(parsed.data.status)}`,
    });
    revalidatePath("/brands");
    revalidatePath(`/brands/${brand.id}`);
    revalidatePath("/dashboard");
    return { ok: true, message: "Status updated." };
  });
}

/** What would be removed with a brand, shown in the delete dialog. */
export async function previewBrandDeleteAction(brandId: string): Promise<ActionResult<BrandDeletePreview>> {
  const id = uuidSchema.safeParse(brandId);
  if (!id.success) return { ok: false, error: "Invalid brand." };
  return withWriteAccess(async ({ ws, supabase }) => {
    if (!canDeleteBrands(ws.role)) return { ok: false, error: "Only owners and admins can delete brands." };
    return { ok: true, data: await getBrandDeletePreview(supabase, ws, id.data) };
  });
}

/** Deletes a brand and everything linked to it, then returns to the brand list. */
export async function deleteBrandAction(brandId: string): Promise<ActionResult> {
  const id = uuidSchema.safeParse(brandId);
  if (!id.success) return { ok: false, error: "Invalid brand." };

  const result = await withWriteAccess<undefined>(async ({ ws, supabase }) => {
    if (!canDeleteBrands(ws.role)) return { ok: false, error: "Only owners and admins can delete brands." };
    const brand = await deleteBrand(supabase, ws, id.data);
    await logActivity(supabase, ws, { entityType: "brand", entityId: brand.id, action: "deleted", summary: `Deleted brand ${brand.name}` });
    // Many pages list brands or their data (agents, uploads, client portal), so refresh them all.
    revalidatePath("/", "layout");
    return { ok: true, message: `${brand.name} deleted.` };
  });
  // redirect() works by throwing, so it must run outside the try/catch in withWriteAccess.
  if (result.ok) redirect("/brands?deleted=1");
  return result;
}
