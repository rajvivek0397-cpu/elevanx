"use server";

import { revalidatePath } from "next/cache";
import { generateListingsSchema, saveListingSchema } from "@/lib/validation/listing-content";
import { uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { askBrandForMissingDetails, generateListings, saveListing, unapproveListing, type GenerateResult } from "@/lib/services/listing-content";
import { logActivity } from "@/lib/services/activity";
import { withWriteAccess } from "./shared";

/** Writes drafts for a few SKUs. The page calls this repeatedly for larger selections. */
export async function generateListingsAction(input: { run_id: string; item_ids: string[]; rewrite: boolean }): Promise<ActionResult<GenerateResult>> {
  const parsed = generateListingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await generateListings(supabase, ws, parsed.data);
    return { ok: true, data: result };
  });
}

/** Saves edits, optionally approving the listing in the same step. */
export async function saveListingAction(input: unknown): Promise<ActionResult> {
  const parsed = saveListingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Some fields are invalid." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const row = await saveListing(supabase, ws, parsed.data);
    if (parsed.data.approve) {
      await logActivity(supabase, ws, {
        entityType: "brand",
        entityId: row.brand_id,
        action: "listing_approved",
        summary: `Approved listing content for SKU ${row.sku}`,
      });
    }
    revalidatePath(`/listings/${row.run_id}`);
    revalidatePath(`/listings/${row.run_id}/${row.item_id}`);
    return { ok: true, message: parsed.data.approve ? "Approved." : "Draft saved." };
  });
}

export async function unapproveListingAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid listing." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const row = await unapproveListing(supabase, ws, parsed.data);
    revalidatePath(`/listings/${row.run_id}`);
    revalidatePath(`/listings/${row.run_id}/${row.item_id}`);
    return { ok: true, message: "Moved back to draft." };
  });
}

/** Sends the brand a portal request (and a fill-in sheet) with every SKU's missing details. */
export async function askBrandForMissingDetailsAction(runId: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(runId);
  if (!parsed.success) return { ok: false, error: "Invalid analysis." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const { skus, brandId } = await askBrandForMissingDetails(supabase, ws, parsed.data);
    await logActivity(supabase, ws, { entityType: "brand", entityId: brandId, action: "missing_details_requested", summary: `Asked the brand for missing details on ${skus} SKU(s)` });
    revalidatePath(`/listings/${parsed.data}`);
    return { ok: true, message: `Sent to the brand's portal: ${skus} SKU${skus === 1 ? "" : "s"} need details. Their answers appear under Clients → Requests.` };
  });
}
