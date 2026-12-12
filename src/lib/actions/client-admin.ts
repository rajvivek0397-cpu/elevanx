"use server";

import { revalidatePath } from "next/cache";
import { canDeleteBrands } from "@/lib/domain/constants";
import { cancelInvite, createApproval, deleteBrandFile, inviteClient, removeClient, saveSubscription, updateRequest, uploadBrandFile, withdrawApproval } from "@/lib/services/client-collab";
import { approvalSchema, fileMetaSchema, inviteSchema, requestUpdateSchema, subscriptionSchema } from "@/lib/validation/client-portal";
import { fieldErrorsOf, uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { formToObject, withWriteAccess } from "./shared";

// Agency-side actions for the client portal: logins, documents, requests,
// approvals and plans.

function refresh(brandId?: string) {
  revalidatePath("/clients", "layout");
  if (brandId) {
    revalidatePath(`/clients/${brandId}`);
    revalidatePath(`/portal/${brandId}`, "layout");
  }
}

export async function inviteClientAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = inviteSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the email address.", fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;
  return withWriteAccess(async ({ ws, supabase }) => {
    await inviteClient(supabase, ws, { brandId: v.brand_id, email: v.email, role: v.role });
    refresh(v.brand_id);
    return { ok: true, message: `Invited ${v.email}. Ask them to sign up at the ElevanX sign-up page with this email.` };
  });
}

export async function cancelInviteAction(input: { inviteId: string; brandId: string }): Promise<ActionResult> {
  if (!uuidSchema.safeParse(input.inviteId).success || !uuidSchema.safeParse(input.brandId).success) return { ok: false, error: "Invalid invite." };
  return withWriteAccess(async ({ ws, supabase }) => {
    await cancelInvite(supabase, ws, input.inviteId);
    refresh(input.brandId);
    return { ok: true };
  });
}

export async function removeClientAction(input: { brandId: string; userId: string }): Promise<ActionResult> {
  if (!uuidSchema.safeParse(input.userId).success || !uuidSchema.safeParse(input.brandId).success) return { ok: false, error: "Invalid login." };
  return withWriteAccess(async ({ ws, supabase }) => {
    await removeClient(supabase, ws, input.brandId, input.userId);
    refresh(input.brandId);
    return { ok: true };
  });
}

export async function staffUploadAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = fileMetaSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const file = formData.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Choose a file to upload." };
  const v = parsed.data;
  return withWriteAccess(async ({ ws, supabase }) => {
    const { data: brand } = await supabase.from("brands").select("id").eq("organization_id", ws.organization.id).eq("id", v.brand_id).maybeSingle();
    if (!brand) return { ok: false, error: "Brand not found." };
    await uploadBrandFile(supabase, { organizationId: ws.organization.id, brandId: v.brand_id, userId: ws.user.id, side: "agency", file, category: v.category, note: v.note ?? null });
    refresh(v.brand_id);
    return { ok: true, message: `Uploaded ${file.name}. The client can see it in their portal.` };
  });
}

export async function deleteFileAction(input: { fileId: string; brandId: string }): Promise<ActionResult> {
  if (!uuidSchema.safeParse(input.fileId).success) return { ok: false, error: "Invalid file." };
  return withWriteAccess(async ({ ws, supabase }) => {
    await deleteBrandFile(supabase, ws, input.fileId);
    refresh(input.brandId);
    return { ok: true };
  });
}

export async function updateRequestAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = requestUpdateSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the reply.", fieldErrors: fieldErrorsOf(parsed.error) };
  const brandId = String(formData.get("brand_id") ?? "");
  return withWriteAccess(async ({ ws, supabase }) => {
    await updateRequest(supabase, ws, { id: parsed.data.id, status: parsed.data.status, response: parsed.data.response ?? null });
    refresh(uuidSchema.safeParse(brandId).success ? brandId : undefined);
    return { ok: true, message: "Saved. The client sees your reply in their portal." };
  });
}

export async function createApprovalAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = approvalSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;
  if (!v.content && !v.file_id) return { ok: false, error: "Add the text to approve or pick a document.", fieldErrors: { content: ["Add the text, or pick a document below"] } };
  return withWriteAccess(async ({ ws, supabase }) => {
    await createApproval(supabase, ws, { brandId: v.brand_id, title: v.title, kind: v.kind, content: v.content ?? null, fileId: v.file_id ?? null });
    refresh(v.brand_id);
    return { ok: true, message: "Sent to the client for approval." };
  });
}

export async function withdrawApprovalAction(input: { id: string; brandId: string }): Promise<ActionResult> {
  if (!uuidSchema.safeParse(input.id).success) return { ok: false, error: "Invalid item." };
  return withWriteAccess(async ({ ws, supabase }) => {
    await withdrawApproval(supabase, ws, input.id);
    refresh(input.brandId);
    return { ok: true };
  });
}

export async function saveSubscriptionAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const raw = { ...formToObject(formData), services: formData.getAll("services").map(String) };
  const parsed = subscriptionSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;
  return withWriteAccess(async ({ ws, supabase }) => {
    if (!canDeleteBrands(ws.role)) return { ok: false, error: "Only owners and admins can change plans." };
    await saveSubscription(supabase, ws, {
      brandId: v.brand_id,
      plan_name: v.plan_name,
      services: v.services,
      monthly_fee: v.monthly_fee,
      billing_cycle: v.billing_cycle,
      status: v.status,
      started_on: v.started_on,
      renews_on: v.renews_on ?? null,
      ai_budget_usd: v.ai_budget_usd ?? null,
      notes: v.notes ?? null,
    });
    refresh(v.brand_id);
    return { ok: true, message: "Plan saved." };
  });
}
