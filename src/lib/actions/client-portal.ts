"use server";

import { revalidatePath } from "next/cache";
import { getClientBrands, getCurrentUser } from "@/lib/auth/session";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { ServiceError } from "@/lib/services/errors";
import { answerRequest, createRequest, decideApproval, uploadBrandFile } from "@/lib/services/client-collab";
import { answerSchema, decisionSchema, fileMetaSchema, requestSchema } from "@/lib/validation/client-portal";
import { fieldErrorsOf, type ActionResult } from "@/lib/validation/shared";
import { formToObject } from "./shared";

// Actions a brand's client user can take in the portal. Each one re-checks
// that the user is a client_admin of that brand; RLS checks it again.

type ClientCtx = { supabase: ServerSupabase; userId: string; organizationId: string };

async function withClientAdmin<T>(brandId: string, fn: (ctx: ClientCtx) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has expired. Please sign in again." };
  const brand = (await getClientBrands()).find((b) => b.id === brandId);
  if (!brand) return { ok: false, error: "You don't have access to this brand." };
  if (brand.role !== "client_admin") return { ok: false, error: "Your login can view this brand but not make changes. Ask your account manager for full access." };
  try {
    const supabase = await createClient();
    // The organization is read through the user's own memberships, never from the form.
    const { data, error } = await supabase.from("brand_members").select("organization_id").eq("brand_id", brandId).eq("user_id", user.id).maybeSingle();
    if (error || !data) return { ok: false, error: "You don't have access to this brand." };
    return await fn({ supabase, userId: user.id, organizationId: data.organization_id });
  } catch (err) {
    if (err instanceof ServiceError) return { ok: false, error: err.message };
    console.error("[portal action]", err);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

export async function sendRequestAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = requestSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;
  return withClientAdmin(v.brand_id, async ({ supabase, userId, organizationId }) => {
    await createRequest(supabase, { organizationId, brandId: v.brand_id, userId, title: v.title, details: v.details ?? null, category: v.category });
    revalidatePath(`/portal/${v.brand_id}`, "layout");
    return { ok: true, message: "Sent. Your account manager will reply here." };
  });
}

export async function uploadDocumentAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = fileMetaSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const file = formData.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Choose a file to upload." };
  const v = parsed.data;
  return withClientAdmin(v.brand_id, async ({ supabase, userId, organizationId }) => {
    await uploadBrandFile(supabase, { organizationId, brandId: v.brand_id, userId, side: "client", file, category: v.category, note: v.note ?? null });
    revalidatePath(`/portal/${v.brand_id}`, "layout");
    return { ok: true, message: `Uploaded ${file.name}.` };
  });
}

export async function decideApprovalAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = decisionSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;
  return withClientAdmin(v.brand_id, async ({ supabase }) => {
    await decideApproval(supabase, { id: v.id, decision: v.decision, comment: v.comment ?? null });
    revalidatePath(`/portal/${v.brand_id}`, "layout");
    return { ok: true, message: v.decision === "approved" ? "Approved. Thank you." : "Sent back with your comments." };
  });
}

export async function answerRequestAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = answerSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  const v = parsed.data;
  return withClientAdmin(v.brand_id, async ({ supabase }) => {
    await answerRequest(supabase, { id: v.id, answer: v.answer });
    revalidatePath(`/portal/${v.brand_id}`, "layout");
    return { ok: true, message: "Thank you. Your account manager will update the listings." };
  });
}
