import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import { createHash } from "node:crypto";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import {
  angleReport,
  checkImage,
  CREATIVE_MARKETPLACES,
  duplicatePositions,
  isShotType,
  MAX_IMAGE_BYTES,
  MAX_IMAGES_PER_SKU,
  productProfile,
  SHOT_TYPE_LABELS,
  summariseSku,
  verdictOf,
  type ImageFacts,
  type ImageMeasurements,
  type ImageVision,
  type ShotType,
} from "@/lib/domain/creative-intelligence";
import { describeClaudeError, isClaudeConfigured } from "@/lib/ai/claude";
import { BRIEF_PROMPT_VERSION, creativeBriefSchema, imageVisionSchema, reviewImage, writeCreativeBrief } from "@/lib/ai/creative-intelligence";
import { ImageReadError, inspectImage } from "@/lib/images/inspect";
import { FetchBlockedError, safeFetch } from "@/lib/audit-engine/safe-fetch";
import { isSchemaError, ServiceError, toServiceError } from "./errors";

type Brand = { id: string; name: string; category: string };

async function getBrand(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<Brand | null> {
  const { data, error } = await supabase.from("brands").select("id, name, category").eq("organization_id", ws.organization.id).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  return data;
}

async function requireBrand(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const brand = await getBrand(supabase, ws, brandId);
  if (!brand) throw new ServiceError("Brand not found.");
  return brand;
}

// ---------------------------------------------------------------------------
// The brand's products: catalogue plus the latest analysed SKU sheet
// ---------------------------------------------------------------------------

export type CreativeProduct = {
  sku: string;
  name: string;
  category: string | null;
  /** Image links from the SKU sheet. */
  imageLinks: string[];
  details: Record<string, unknown> | null;
};

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

async function loadProducts(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<CreativeProduct[]> {
  const org = ws.organization.id;
  const [products, run] = await Promise.all([
    supabase.from("products").select("sku, name, category").eq("organization_id", org).eq("brand_id", brandId).order("sku").limit(1000),
    supabase.from("product_intelligence_runs").select("id").eq("organization_id", org).eq("brand_id", brandId).order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (products.error) throw toServiceError(products.error, "load the product catalogue");
  // The SKU sheet is optional: no Product Intelligence tables just means no sheet.
  let items: { sku: string; name: string; attributes: Json }[] = [];
  if (run.error && !isSchemaError(run.error)) throw toServiceError(run.error, "load the SKU sheet");
  if (run.data) {
    const res = await supabase.from("product_intelligence_items").select("sku, name, attributes").eq("organization_id", org).eq("run_id", run.data.id).order("line").limit(1000);
    if (res.error) throw toServiceError(res.error, "load the SKU sheet");
    items = res.data;
  }
  const bySku = new Map<string, CreativeProduct>();
  for (const it of items) {
    const a = it.attributes && typeof it.attributes === "object" && !Array.isArray(it.attributes) ? (it.attributes as Record<string, unknown>) : {};
    const links = Array.isArray(a.images) ? a.images.filter((u): u is string => typeof u === "string" && /^https?:\/\//i.test(u)).slice(0, MAX_IMAGES_PER_SKU) : [];
    bySku.set(it.sku.toUpperCase(), { sku: it.sku, name: it.name, category: str(a.category), imageLinks: links, details: a });
  }
  for (const p of products.data) {
    const key = p.sku.toUpperCase();
    const found = bySku.get(key);
    if (found) found.category ??= p.category;
    else bySku.set(key, { sku: p.sku, name: p.name, category: p.category, imageLinks: [], details: null });
  }
  return [...bySku.values()];
}

// ---------------------------------------------------------------------------
// Images
// ---------------------------------------------------------------------------

const IMAGE_COLUMNS = "id, sku, position, file_name, source, source_url, format, width, height, file_bytes, sha256, measured, shot_type, shot_type_by, vision, vision_model, vision_error, updated_at";

type ImageRow = {
  id: string;
  sku: string;
  position: number;
  file_name: string;
  source: "upload" | "link";
  source_url: string | null;
  format: string;
  width: number;
  height: number;
  file_bytes: number;
  sha256: string;
  measured: Json;
  shot_type: string | null;
  shot_type_by: "ai" | "team" | null;
  vision: Json | null;
  vision_model: string | null;
  vision_error: string | null;
  updated_at: string;
};

function toFacts(row: ImageRow): ImageFacts & { shot_type: ShotType | null } {
  const parsed = row.vision ? imageVisionSchema.safeParse(row.vision) : null;
  return {
    position: row.position,
    format: row.format,
    width: row.width,
    height: row.height,
    file_bytes: row.file_bytes,
    measured: row.measured as unknown as ImageMeasurements,
    vision: parsed?.success ? (parsed.data as ImageVision) : null,
    shot_type: isShotType(row.shot_type) ? row.shot_type : null,
  };
}

function skuView(product: CreativeProduct | null, brand: Brand, rows: ImageRow[]) {
  const facts = rows.map(toFacts);
  const profile = productProfile(product?.category, product?.name, brand.category);
  return {
    summary: summariseSku(facts),
    angles: angleReport(profile, facts),
    duplicates: duplicatePositions(rows),
  };
}

const sameSku = (a: string, b: string) => a.toUpperCase() === b.toUpperCase();

// ---------------------------------------------------------------------------
// Overview and pages
// ---------------------------------------------------------------------------

export async function listCreativeBrands(supabase: ServerSupabase, ws: Workspace) {
  const org = ws.organization.id;
  const [brands, images, briefs] = await Promise.all([
    supabase.from("brands").select("id, name, category").eq("organization_id", org).order("name").limit(500),
    supabase.from("creative_images").select("brand_id, sku").eq("organization_id", org).limit(20000),
    supabase.from("creative_briefs").select("brand_id").eq("organization_id", org).limit(20000),
  ]);
  if (brands.error) throw toServiceError(brands.error, "load brands");
  if (images.error) throw toServiceError(images.error, "load product images");
  if (briefs.error) throw toServiceError(briefs.error, "load creative briefs");
  return brands.data.map((b) => {
    const mine = images.data.filter((i) => i.brand_id === b.id);
    return {
      ...b,
      images: mine.length,
      skus: new Set(mine.map((i) => i.sku.toUpperCase())).size,
      briefs: briefs.data.filter((x) => x.brand_id === b.id).length,
    };
  });
}

export async function getBrandCreatives(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const brand = await getBrand(supabase, ws, brandId);
  if (!brand) return null;
  const org = ws.organization.id;
  const [products, images, briefs] = await Promise.all([
    loadProducts(supabase, ws, brandId),
    supabase.from("creative_images").select(`${IMAGE_COLUMNS}, thumbnail`).eq("organization_id", org).eq("brand_id", brandId).order("sku").order("position").limit(5000),
    supabase.from("creative_briefs").select("sku, updated_at").eq("organization_id", org).eq("brand_id", brandId).limit(5000),
  ]);
  if (images.error) throw toServiceError(images.error, "load product images");
  if (briefs.error) throw toServiceError(briefs.error, "load creative briefs");

  const skus = new Map<string, { sku: string; name: string | null; product: CreativeProduct | null }>();
  for (const p of products) skus.set(p.sku.toUpperCase(), { sku: p.sku, name: p.name, product: p });
  for (const i of images.data) if (!skus.has(i.sku.toUpperCase())) skus.set(i.sku.toUpperCase(), { sku: i.sku, name: null, product: null });

  const rows = [...skus.values()].map(({ sku, name, product }) => {
    const mine = images.data.filter((i) => sameSku(i.sku, sku)) as (ImageRow & { thumbnail: string })[];
    const view = skuView(product, brand, mine);
    return {
      sku,
      name,
      category: product?.category ?? null,
      imageLinks: product?.imageLinks.length ?? 0,
      mainThumbnail: mine.find((i) => i.position === 1)?.thumbnail ?? null,
      ...view,
      briefAt: briefs.data.find((b) => sameSku(b.sku, sku))?.updated_at ?? null,
    };
  });
  // SKUs with images first, then the rest in SKU order.
  rows.sort((a, b) => Number(b.summary.images > 0) - Number(a.summary.images > 0) || a.sku.localeCompare(b.sku));

  const withImages = rows.filter((r) => r.summary.images);
  return {
    brand,
    skus: rows,
    totals: {
      skus: rows.length,
      withImages: withImages.length,
      images: images.data.length,
      mainFails: Object.fromEntries(CREATIVE_MARKETPLACES.map((m) => [m, withImages.filter((r) => r.summary.verdict[m].main === "fail").length])) as Record<
        (typeof CREATIVE_MARKETPLACES)[number],
        number
      >,
      missingAngles: withImages.reduce((n, r) => n + r.angles.missing.filter((x) => x.importance === "required").length, 0),
      briefs: briefs.data.length,
    },
  };
}

async function loadSkuImages(supabase: ServerSupabase, ws: Workspace, brandId: string, sku: string, withThumbnails = false) {
  const { data, error } = await supabase
    .from("creative_images")
    .select(withThumbnails ? `${IMAGE_COLUMNS}, thumbnail` : IMAGE_COLUMNS)
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .eq("sku", sku)
    .order("position")
    .limit(MAX_IMAGES_PER_SKU * 2);
  if (error) throw toServiceError(error, "load the product images");
  return data as unknown as (ImageRow & { thumbnail?: string })[];
}

async function loadSku(supabase: ServerSupabase, ws: Workspace, brandId: string, rawSku: string) {
  const brand = await getBrand(supabase, ws, brandId);
  if (!brand) return null;
  const products = await loadProducts(supabase, ws, brandId);
  const product = products.find((p) => sameSku(p.sku, rawSku)) ?? null;
  const sku = product?.sku ?? rawSku;
  const images = await loadSkuImages(supabase, ws, brandId, sku, true);
  const view = skuView(product, brand, images);
  const checked = images.map((row) => {
    const facts = toFacts(row);
    const checks = Object.fromEntries(
      CREATIVE_MARKETPLACES.map((m) => {
        const issues = checkImage(facts, m);
        return [m, { issues, verdict: verdictOf(issues) }];
      }),
    ) as Record<(typeof CREATIVE_MARKETPLACES)[number], { issues: ReturnType<typeof checkImage>; verdict: ReturnType<typeof verdictOf> }>;
    return { row, facts, checks };
  });
  const payload = briefPayload(brand, sku, product, checked, view);
  return { brand, sku, product, images: checked, ...view, payload, inputsHash: hashOf(payload) };
}

function briefPayload(
  brand: Brand,
  sku: string,
  product: CreativeProduct | null,
  images: { facts: ImageFacts & { shot_type: ShotType | null }; checks: Record<string, { issues: { severity: string; message: string; basis: string }[]; verdict: string }> }[],
  view: ReturnType<typeof skuView>,
) {
  const d = product?.details ?? {};
  const pick = (k: string) => (d[k] === undefined || d[k] === null || d[k] === "" ? undefined : d[k]);
  return {
    brand: { name: brand.name, category: brand.category },
    product: {
      sku,
      name: product?.name ?? null,
      category: product?.category ?? null,
      bullets: Array.isArray(d.bullets) ? d.bullets : undefined,
      description: typeof d.description === "string" ? d.description.slice(0, 1500) : undefined,
      colour: pick("colour"),
      size: pick("size"),
      material: pick("material"),
      dimensions: pick("dimensions"),
      weight: pick("weight"),
      net_quantity: pick("net_quantity"),
    },
    product_type: view.angles.profile,
    images: images.map(({ facts, checks }) => ({
      position: facts.position,
      shot_type: facts.shot_type ? SHOT_TYPE_LABELS[facts.shot_type] : "not known",
      pixels: `${facts.width}x${facts.height}`,
      format: facts.format,
      what_claude_saw: facts.vision?.description ?? null,
      amazon: { verdict: checks.amazon.verdict, issues: checks.amazon.issues.map((i) => i.message) },
      flipkart: { verdict: checks.flipkart.verdict, issues: checks.flipkart.issues.map((i) => i.message) },
    })),
    duplicate_images: view.duplicates,
    angles_covered: view.angles.coverage.filter((c) => c.positions.length).map((c) => ({ angle: c.need.label, images: c.positions })),
    angles_missing: view.angles.missing.map((n) => ({ angle: n.label, importance: n.importance, why: n.why })),
    images_without_shot_type: view.angles.unclassified,
  };
}

const hashOf = (payload: unknown) => createHash("sha256").update(JSON.stringify({ v: BRIEF_PROMPT_VERSION, p: payload })).digest("hex");

export async function getSkuCreatives(supabase: ServerSupabase, ws: Workspace, brandId: string, sku: string) {
  const loaded = await loadSku(supabase, ws, brandId, sku);
  if (!loaded) return null;
  const { data, error } = await supabase
    .from("creative_briefs")
    .select("brief, inputs_hash, ai_model, updated_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .eq("sku", loaded.sku)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the creative brief");
  const parsed = data ? creativeBriefSchema.safeParse(data.brief) : null;
  const { payload: _payload, inputsHash, ...rest } = loaded;
  void _payload;
  return {
    ...rest,
    brief: data && parsed?.success ? { content: parsed.data, model: data.ai_model, updatedAt: data.updated_at, stale: data.inputs_hash !== inputsHash } : null,
  };
}

// ---------------------------------------------------------------------------
// Adding images
// ---------------------------------------------------------------------------

type AddInput = { brandId: string; sku: string; fileName: string; bytes: Uint8Array; source: "upload" | "link"; sourceUrl?: string | null };

/** Saves one image (measured by code), then asks Claude to review it if Claude is set up. */
export async function addCreativeImage(supabase: ServerSupabase, ws: Workspace, input: AddInput) {
  const brand = await requireBrand(supabase, ws, input.brandId);
  if (input.bytes.byteLength > MAX_IMAGE_BYTES) throw new ServiceError("The image is over 10 MB, the marketplace limit. Export it as a JPEG at 80 to 90% quality.");
  const products = await loadProducts(supabase, ws, brand.id);
  const product = products.find((p) => sameSku(p.sku, input.sku)) ?? null;
  const sku = product?.sku ?? input.sku;
  const existing = await loadSkuImages(supabase, ws, brand.id, sku);
  if (existing.length >= MAX_IMAGES_PER_SKU) throw new ServiceError(`${sku} already has ${MAX_IMAGES_PER_SKU} images. Remove one first.`);

  let inspected: Awaited<ReturnType<typeof inspectImage>>;
  try {
    inspected = await inspectImage(input.bytes);
  } catch (err) {
    if (err instanceof ImageReadError) throw new ServiceError(err.message);
    console.error("[creative inspect]", err);
    throw new ServiceError("Couldn't read this image. Save it again as a JPEG and retry.");
  }
  if (existing.some((e) => e.sha256 === inspected.sha256)) throw new ServiceError(`This exact image is already saved for ${sku}.`);

  const position = existing.reduce((n, e) => Math.max(n, e.position), 0) + 1;
  const { data: row, error } = await supabase
    .from("creative_images")
    .insert({
      organization_id: ws.organization.id,
      brand_id: brand.id,
      sku,
      position,
      file_name: input.fileName.slice(0, 200) || "image",
      source: input.source,
      source_url: input.sourceUrl?.slice(0, 1000) ?? null,
      format: inspected.format.slice(0, 10),
      width: inspected.width,
      height: inspected.height,
      file_bytes: inspected.fileBytes,
      sha256: inspected.sha256,
      thumbnail: inspected.thumbnail,
      review_copy: inspected.reviewCopy.length <= 3_000_000 ? inspected.reviewCopy : null,
      measured: inspected.measured as unknown as Json,
      created_by: ws.user.id,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") throw new ServiceError(`This exact image is already saved for ${sku}.`);
    throw toServiceError(error, "save the image");
  }

  let review: { ok: boolean; error?: string } | null = null;
  if (isClaudeConfigured()) review = await withAiUsage({ supabase, ws, brandId: brand.id, agent: "creative-intelligence" }, () => runReview(supabase, ws, row.id, inspected.reviewCopy, { sku, product: product?.name ?? sku, category: product?.category ?? brand.category, position }));
  return { sku, position, reviewed: review?.ok ?? false, reviewError: review?.error ?? null };
}

async function runReview(supabase: ServerSupabase, ws: Workspace, imageId: string, image: string, context: Parameters<typeof reviewImage>[1]) {
  try {
    const { vision, model } = await reviewImage(image, context);
    const { data: current } = await supabase.from("creative_images").select("shot_type_by").eq("organization_id", ws.organization.id).eq("id", imageId).maybeSingle();
    // A shot type the team picked by hand is kept.
    const keepTeam = current?.shot_type_by === "team";
    const { error } = await supabase
      .from("creative_images")
      .update({
        vision: vision as unknown as Json,
        vision_model: model.slice(0, 80),
        vision_error: null,
        ...(keepTeam ? {} : { shot_type: vision.shot_type, shot_type_by: "ai" as const }),
        updated_at: new Date().toISOString(),
      })
      .eq("organization_id", ws.organization.id)
      .eq("id", imageId);
    if (error) throw toServiceError(error, "save Claude's review");
    return { ok: true };
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    console.error("[creative vision]", err);
    const message = describeClaudeError(err).slice(0, 300);
    await supabase.from("creative_images").update({ vision_error: message, updated_at: new Date().toISOString() }).eq("organization_id", ws.organization.id).eq("id", imageId);
    return { ok: false, error: message };
  }
}

/** Downloads the SKU sheet's image links for one SKU (those not saved yet). */
export async function importImageLinks(supabase: ServerSupabase, ws: Workspace, brandId: string, rawSku: string) {
  await requireBrand(supabase, ws, brandId);
  const products = await loadProducts(supabase, ws, brandId);
  const product = products.find((p) => sameSku(p.sku, rawSku));
  if (!product?.imageLinks.length) throw new ServiceError("The SKU sheet has no image links for this SKU.");
  const existing = await loadSkuImages(supabase, ws, brandId, product.sku);
  const done = new Set(existing.map((e) => e.source_url).filter(Boolean));
  const todo = product.imageLinks.filter((u) => !done.has(u));
  let added = 0;
  let reviewed = 0;
  const failed: string[] = [];
  for (const url of todo) {
    try {
      const res = await safeFetch(url, { maxBytes: MAX_IMAGE_BYTES, timeoutMs: 20_000, accept: "image/avif,image/webp,image/jpeg,image/png,image/*;q=0.8" });
      if (!res) throw new ServiceError("over 10 MB");
      if (res.status >= 400) throw new ServiceError(`the site answered ${res.status}`);
      const name = decodeURIComponent(new URL(res.url).pathname.split("/").pop() || "image").slice(0, 200);
      const r = await addCreativeImage(supabase, ws, { brandId, sku: product.sku, fileName: name, bytes: res.body, source: "link", sourceUrl: url });
      added += 1;
      if (r.reviewed) reviewed += 1;
    } catch (err) {
      const why = err instanceof ServiceError || err instanceof FetchBlockedError ? err.message : "couldn't download it";
      failed.push(`${url.slice(0, 120)}: ${why}`);
    }
  }
  return { added, reviewed, skipped: product.imageLinks.length - todo.length, failed };
}

/** Asks Claude to review the SKU's images that have no review yet (or all of them). */
export async function reviewSkuImages(supabase: ServerSupabase, ws: Workspace, brandId: string, rawSku: string, all: boolean) {
  if (!isClaudeConfigured()) throw new ServiceError("AI review is switched off: ANTHROPIC_API_KEY is not set on the server.");
  const brand = await requireBrand(supabase, ws, brandId);
  const products = await loadProducts(supabase, ws, brandId);
  const product = products.find((p) => sameSku(p.sku, rawSku)) ?? null;
  const sku = product?.sku ?? rawSku;
  const images = await loadSkuImages(supabase, ws, brandId, sku);
  const todo = images.filter((i) => all || !i.vision);
  let reviewed = 0;
  let lastError: string | null = null;
  for (const img of todo) {
    const { data, error } = await supabase.from("creative_images").select("review_copy").eq("organization_id", ws.organization.id).eq("id", img.id).maybeSingle();
    if (error) throw toServiceError(error, "load the image");
    if (!data?.review_copy) {
      lastError = `Image ${img.position} has no copy to review: remove it and upload it again.`;
      continue;
    }
    const reviewCopy = data.review_copy;
    const r = await withAiUsage({ supabase, ws, brandId: brand.id, agent: "creative-intelligence" }, () => runReview(supabase, ws, img.id, reviewCopy, { sku, product: product?.name ?? sku, category: product?.category ?? brand.category, position: img.position }));
    if (r.ok) reviewed += 1;
    else lastError = r.error ?? null;
  }
  return { reviewed, total: todo.length, error: lastError };
}

// ---------------------------------------------------------------------------
// Editing the set
// ---------------------------------------------------------------------------

async function getImage(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase.from("creative_images").select("id, brand_id, sku, position").eq("organization_id", ws.organization.id).eq("id", id).maybeSingle();
  if (error) throw toServiceError(error, "load the image");
  if (!data) throw new ServiceError("Image not found.");
  return data;
}

async function renumber(supabase: ServerSupabase, ws: Workspace, brandId: string, sku: string, order: string[]) {
  const now = new Date().toISOString();
  for (const [i, id] of order.entries()) {
    const { error } = await supabase.from("creative_images").update({ position: i + 1, updated_at: now }).eq("organization_id", ws.organization.id).eq("brand_id", brandId).eq("id", id);
    if (error) throw toServiceError(error, "reorder the images");
  }
}

export async function setShotType(supabase: ServerSupabase, ws: Workspace, id: string, shotType: ShotType | null) {
  const img = await getImage(supabase, ws, id);
  const { error } = await supabase
    .from("creative_images")
    .update({ shot_type: shotType, shot_type_by: shotType ? "team" : null, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", id);
  if (error) throw toServiceError(error, "save the shot type");
  return img;
}

export async function makeMainImage(supabase: ServerSupabase, ws: Workspace, id: string) {
  const img = await getImage(supabase, ws, id);
  const images = await loadSkuImages(supabase, ws, img.brand_id, img.sku);
  await renumber(supabase, ws, img.brand_id, img.sku, [id, ...images.filter((i) => i.id !== id).map((i) => i.id)]);
  return img;
}

export async function deleteCreativeImage(supabase: ServerSupabase, ws: Workspace, id: string) {
  const img = await getImage(supabase, ws, id);
  const { error } = await supabase.from("creative_images").delete().eq("organization_id", ws.organization.id).eq("id", id);
  if (error) throw toServiceError(error, "remove the image");
  const rest = await loadSkuImages(supabase, ws, img.brand_id, img.sku);
  await renumber(supabase, ws, img.brand_id, img.sku, rest.map((i) => i.id));
  return img;
}

// ---------------------------------------------------------------------------
// Creative brief (Claude)
// ---------------------------------------------------------------------------

export async function generateCreativeBrief(supabase: ServerSupabase, ws: Workspace, brandId: string, rawSku: string) {
  const loaded = await loadSku(supabase, ws, brandId, rawSku);
  if (!loaded) throw new ServiceError("Brand not found.");
  const { sku, payload, inputsHash } = loaded;
  const { data: existing, error } = await supabase.from("creative_briefs").select("id, inputs_hash").eq("organization_id", ws.organization.id).eq("brand_id", brandId).eq("sku", sku).maybeSingle();
  if (error) throw toServiceError(error, "load the creative brief");
  if (existing?.inputs_hash === inputsHash) return { reused: true };
  if (!isClaudeConfigured()) throw new ServiceError("AI briefs are switched off: ANTHROPIC_API_KEY is not set on the server.");

  let result: Awaited<ReturnType<typeof writeCreativeBrief>>;
  try {
    result = await withAiUsage({ supabase, ws, brandId: brandId, agent: "creative-intelligence" }, () => writeCreativeBrief(payload));
  } catch (err) {
    console.error("[creative brief ai]", err);
    throw new ServiceError(describeClaudeError(err));
  }
  // Drop fixes that point at an image that doesn't exist.
  const positions = new Set(loaded.images.map((i) => i.facts.position));
  const brief = { ...result.brief, fixes: result.brief.fixes.filter((f) => positions.has(f.image_position)) };
  const values = { brief: brief as unknown as Json, inputs_hash: inputsHash, ai_model: result.model.slice(0, 80) };
  const { error: saveError } = existing
    ? await supabase
        .from("creative_briefs")
        .update({ ...values, created_by: ws.user.id, updated_at: new Date().toISOString() })
        .eq("id", existing.id)
    : await supabase.from("creative_briefs").insert({ ...values, organization_id: ws.organization.id, brand_id: brandId, sku, created_by: ws.user.id });
  if (saveError) throw toServiceError(saveError, "save the creative brief");
  return { reused: false };
}
