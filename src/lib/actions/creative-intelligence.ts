"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { uuidSchema, type ActionResult } from "@/lib/validation/shared";
import { cleanSku, MAX_IMAGE_BYTES, SHOT_TYPES, skuParam } from "@/lib/domain/creative-intelligence";
import {
  addCreativeImage,
  deleteCreativeImage,
  generateCreativeBrief,
  importImageLinks,
  makeMainImage,
  reviewSkuImages,
  setShotType,
} from "@/lib/services/creative-intelligence";
import { logActivity } from "@/lib/services/activity";
import { withWriteAccess } from "./shared";

const skuSchema = z.preprocess((v) => (typeof v === "string" ? cleanSku(v) : v), z.string().min(1, "Enter the SKU").max(64));

const refresh = (brandId: string, sku: string) => {
  revalidatePath(`/creatives/${brandId}`);
  revalidatePath(`/creatives/${brandId}/${skuParam(sku)}`);
  revalidatePath("/creatives");
};

/** One image per call, sent as FormData (brand_id, sku, file). */
export async function uploadCreativeImageAction(form: FormData): Promise<ActionResult<{ sku: string; position: number; reviewed: boolean; reviewError: string | null }>> {
  const brandId = uuidSchema.safeParse(form.get("brand_id"));
  const sku = skuSchema.safeParse(form.get("sku"));
  const file = form.get("file");
  if (!brandId.success) return { ok: false, error: "Invalid brand." };
  if (!sku.success) return { ok: false, error: "Pick or type the SKU these images belong to." };
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Choose an image file." };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: `${file.name} is over 10 MB, the marketplace limit. Export it as a JPEG at 80 to 90% quality.` };
  return withWriteAccess(async ({ ws, supabase }) => {
    const result = await addCreativeImage(supabase, ws, {
      brandId: brandId.data,
      sku: sku.data,
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      source: "upload",
    });
    refresh(brandId.data, result.sku);
    return { ok: true, data: result };
  });
}

const skuInput = z.object({ brand_id: uuidSchema, sku: skuSchema });

export async function importImageLinksAction(input: unknown): Promise<ActionResult<{ added: number; failed: string[] }>> {
  const parsed = skuInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid SKU." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const r = await importImageLinks(supabase, ws, parsed.data.brand_id, parsed.data.sku);
    if (r.added) {
      await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data.brand_id, action: "creative_images", summary: `Added ${r.added} images for ${parsed.data.sku} from the SKU sheet links` });
    }
    refresh(parsed.data.brand_id, parsed.data.sku);
    const parts = [r.added ? `Added ${r.added} image${r.added === 1 ? "" : "s"} from the SKU sheet links.` : "No new images were added."];
    if (r.skipped) parts.push(`${r.skipped} link${r.skipped === 1 ? " was" : "s were"} already saved.`);
    return { ok: true, data: { added: r.added, failed: r.failed }, message: parts.join(" ") };
  });
}

export async function reviewSkuImagesAction(input: unknown): Promise<ActionResult> {
  const parsed = skuInput.extend({ all: z.boolean().default(false) }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid SKU." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const r = await reviewSkuImages(supabase, ws, parsed.data.brand_id, parsed.data.sku, parsed.data.all);
    refresh(parsed.data.brand_id, parsed.data.sku);
    if (!r.total) return { ok: true, message: "Every image already has a review." };
    if (!r.reviewed && r.error) return { ok: false, error: r.error };
    return { ok: true, message: `Claude reviewed ${r.reviewed} of ${r.total} image${r.total === 1 ? "" : "s"}.${r.error ? ` Last problem: ${r.error}` : ""}` };
  });
}

export async function setShotTypeAction(input: unknown): Promise<ActionResult> {
  const parsed = z.object({ id: uuidSchema, shot_type: z.enum(SHOT_TYPES).nullable() }).safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid shot type." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const img = await setShotType(supabase, ws, parsed.data.id, parsed.data.shot_type);
    refresh(img.brand_id, img.sku);
    return { ok: true };
  });
}

export async function makeMainImageAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid image." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const img = await makeMainImage(supabase, ws, parsed.data);
    refresh(img.brand_id, img.sku);
    return { ok: true, message: "Main image changed." };
  });
}

export async function deleteCreativeImageAction(id: string): Promise<ActionResult> {
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) return { ok: false, error: "Invalid image." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const img = await deleteCreativeImage(supabase, ws, parsed.data);
    refresh(img.brand_id, img.sku);
    return { ok: true, message: "Image removed." };
  });
}

export async function writeCreativeBriefAction(input: unknown): Promise<ActionResult<{ reused: boolean }>> {
  const parsed = skuInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid SKU." };
  return withWriteAccess(async ({ ws, supabase }) => {
    const r = await generateCreativeBrief(supabase, ws, parsed.data.brand_id, parsed.data.sku);
    if (!r.reused) await logActivity(supabase, ws, { entityType: "brand", entityId: parsed.data.brand_id, action: "creative_brief", summary: `Wrote a creative brief for ${parsed.data.sku}` });
    refresh(parsed.data.brand_id, parsed.data.sku);
    return { ok: true, data: r, message: r.reused ? "The brief is already up to date." : "Creative brief written." };
  });
}
