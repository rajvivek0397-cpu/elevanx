"use server";

import { revalidatePath } from "next/cache";
import { marketplaceAccountSchema, notNeededSchema, onboardingProfileSchema } from "@/lib/validation/client-onboarding";
import { fieldErrorsOf, uuidSchema, type ActionResult } from "@/lib/validation/shared";
import {
  deleteMarketplaceAccount,
  generateClientRequest,
  saveMarketplaceAccount,
  saveOnboardingProfile,
  setItemNotNeeded,
  setUpWorkspace,
} from "@/lib/services/client-onboarding";
import { logActivity } from "@/lib/services/activity";
import { MARKETPLACE_LABELS } from "@/lib/domain/client-onboarding";
import { withWriteAccess } from "./shared";

const refresh = (brandId: string) => {
  revalidatePath("/client-onboarding");
  revalidatePath(`/client-onboarding/${brandId}`);
  revalidatePath(`/brands/${brandId}`);
};

export async function saveOnboardingProfileAction(input: unknown): Promise<ActionResult> {
  const parsed = onboardingProfileSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    await saveOnboardingProfile(supabase, ws, parsed.data);
    await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data.brand_id, action: "onboarding_profile", summary: "Saved the company and brand details" });
    refresh(parsed.data.brand_id);
    return { ok: true, message: "Company and brand details saved." };
  });
}

export async function saveMarketplaceAccountAction(input: unknown): Promise<ActionResult> {
  const parsed = marketplaceAccountSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };
  return withWriteAccess(async ({ ws, supabase }) => {
    const { updated } = await saveMarketplaceAccount(supabase, ws, parsed.data);
    const label = MARKETPLACE_LABELS[parsed.data.marketplace];
    await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data.brand_id, action: "onboarding_account", summary: `${updated ? "Updated" : "Added"} the ${label} account details` });
    refresh(parsed.data.brand_id);
    return { ok: true, message: `${label} account ${updated ? "updated" : "added"}.` };
  });
}

export async function deleteMarketplaceAccountAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid account." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const brandId = await deleteMarketplaceAccount(supabase, ws, parsed.data);
    refresh(brandId);
    return { ok: true, message: "Account removed." };
  });
}

export async function setItemNotNeededAction(input: unknown): Promise<ActionResult> {
  const parsed = notNeededSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid checklist item." };
  return withWriteAccess(async ({ ws, supabase }) => {
    await setItemNotNeeded(supabase, ws, parsed.data.brand_id, parsed.data.item, parsed.data.not_needed);
    refresh(parsed.data.brand_id);
    return { ok: true };
  });
}

export async function setUpWorkspaceAction(brandId: string): Promise<ActionResult<{ tasksAdded: number }>> {
  const parsed = uuidSchema.safeParse(brandId);
  if (!parsed.success) return { ok: false, error: "Invalid brand." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await setUpWorkspace(supabase, ws, parsed.data);
    await logActivity(supabase, ws, {
      entityType: "brand",
      entityId: parsed.data,
      action: "onboarding_workspace",
      summary: `Set up the ${result.brandName} workspace (${result.tasksAdded} onboarding task${result.tasksAdded === 1 ? "" : "s"} added)`,
    });
    refresh(parsed.data);
    return {
      ok: true,
      data: { tasksAdded: result.tasksAdded },
      message: result.tasksAdded
        ? `Workspace ready. ${result.tasksAdded} onboarding task${result.tasksAdded === 1 ? "" : "s"} added to the brand.`
        : "Workspace ready. Every open item already has a task.",
    };
  });
}

export async function writeClientRequestAction(brandId: string): Promise<ActionResult<{ reused: boolean }>> {
  const parsed = uuidSchema.safeParse(brandId);
  if (!parsed.success) return { ok: false, error: "Invalid brand." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await generateClientRequest(supabase, ws, parsed.data);
    if (!result.reused) {
      await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data, action: "onboarding_request", summary: "Wrote the onboarding request for the client" });
    }
    refresh(parsed.data);
    return { ok: true, data: result, message: result.reused ? "The message is already up to date." : "Message written." };
  });
}
