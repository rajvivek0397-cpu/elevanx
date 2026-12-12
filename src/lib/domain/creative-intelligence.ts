// Creative Intelligence: the marketplace image rules, the angles each kind
// of product needs, and the checks that turn what was measured from an image
// (plain code) and what Claude saw in it into a pass / warning / fail per
// marketplace. Pure functions, no I/O, so the rules are easy to test and to
// change when Amazon or Flipkart change theirs.
//
// The rules come from the marketplaces' public seller guides as of December
// 2026. They change from time to time: check Seller Central and Seller Hub
// before relying on a borderline result.

export const CREATIVE_MARKETPLACES = ["amazon", "flipkart"] as const;
export type CreativeMarketplace = (typeof CREATIVE_MARKETPLACES)[number];
export const CREATIVE_MARKETPLACE_LABELS: Record<CreativeMarketplace, string> = { amazon: "Amazon.in", flipkart: "Flipkart" };

export const RULE_SOURCES = [
  { label: "Amazon Seller Central help: technical image requirements", url: "https://sellercentral.amazon.com/gp/help/external/G9FUUH87RBNXGKB7" },
  { label: "Amazon India seller blog: product photography for Amazon", url: "https://sell.amazon.in/seller-blog/how-to-do-product-photography-for-amazon" },
  { label: "Flipkart image guidelines (as used by Flipkart listing partners)", url: "https://platform.fynd.com/help/docs/openapi/listings-management/flipkart/image-guidelines-flipkart" },
];

/** Most images kept per SKU. Amazon takes 9, Flipkart a few more. */
export const MAX_IMAGES_PER_SKU = 12;
/** Largest file accepted (Amazon's limit is 10 MB). */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp,image/tiff,image/gif,.jpg,.jpeg,.png,.webp,.tif,.tiff,.gif";

// ---------------------------------------------------------------------------
// Shot types and the angles each kind of product needs
// ---------------------------------------------------------------------------

export const SHOT_TYPES = [
  "front",
  "back",
  "side",
  "angled",
  "top",
  "bottom",
  "detail",
  "scale",
  "lifestyle",
  "on_model",
  "infographic",
  "dimensions",
  "in_the_box",
  "packaging",
  "variants",
  "other",
] as const;
export type ShotType = (typeof SHOT_TYPES)[number];

export const SHOT_TYPE_LABELS: Record<ShotType, string> = {
  front: "Front",
  back: "Back",
  side: "Side",
  angled: "Angled (3/4 view)",
  top: "Top",
  bottom: "Bottom / sole",
  detail: "Close-up detail",
  scale: "Size / scale (in hand, next to an object)",
  lifestyle: "In use / lifestyle",
  on_model: "On a model",
  infographic: "Features infographic",
  dimensions: "Dimensions diagram",
  in_the_box: "What's in the box",
  packaging: "Packaging",
  variants: "Colours / variants",
  other: "Other",
};

export const isShotType = (v: unknown): v is ShotType => typeof v === "string" && (SHOT_TYPES as readonly string[]).includes(v);

export type ProductProfile = "general" | "apparel" | "footwear" | "accessories" | "beauty" | "electronics";
export const PROFILE_LABELS: Record<ProductProfile, string> = {
  general: "Home, kitchen and general products",
  apparel: "Clothing",
  footwear: "Footwear",
  accessories: "Bags, jewellery, watches and eyewear",
  beauty: "Beauty, personal care and wellness",
  electronics: "Electronics and appliances",
};

const PROFILE_WORDS: [ProductProfile, RegExp][] = [
  ["footwear", /\b(shoe|shoes|footwear|sneaker|sandal|slipper|chappal|heel|boot|loafer|flip ?flop|floater)s?\b/i],
  ["apparel", /\b(apparel|clothing|fashion|kurta|kurti|saree|sari|dress|shirt|t-?shirt|top|jeans|trouser|pant|legging|ethnic|lehenga|innerwear|lingerie|kidswear|menswear|womenswear|jacket|hoodie)s?\b/i],
  ["accessories", /\b(jewell?ery|earring|necklace|ring|bracelet|bangle|watch|wallet|handbag|bag|backpack|belt|sunglass|eyewear|accessor(y|ies))(es|s)?\b/i],
  ["beauty", /\b(beauty|cosmetic|skin ?care|hair ?care|makeup|serum|cream|lotion|shampoo|soap|perfume|fragrance|personal care|wellness|ayurved|lipstick|sunscreen|face ?wash)s?\b/i],
  ["electronics", /\b(electronic|appliance|gadget|mobile|phone|charger|cable|earbud|headphone|speaker|laptop|camera|smart ?watch|power ?bank|mixer|grinder|kettle|iron|trimmer)s?\b/i],
];

/** Picks the angle checklist for a product from its category and name (brand category as a fallback). */
export function productProfile(...texts: (string | null | undefined)[]): ProductProfile {
  for (const t of texts) {
    if (!t) continue;
    for (const [profile, re] of PROFILE_WORDS) if (re.test(t)) return profile;
  }
  return "general";
}

export type AngleNeed = {
  key: string;
  label: string;
  /** Any of these shot types covers the need. */
  covers: ShotType[];
  importance: "required" | "recommended";
  why: string;
};

const NEED = {
  front: { key: "front", label: "Front view on white", covers: ["front"], importance: "required", why: "The main image: the product alone, from the front, on a pure white background." },
  back: { key: "back", label: "Back view", covers: ["back"], importance: "recommended", why: "Shoppers want to see the back before they buy." },
  sideOrAngle: { key: "side", label: "Side or 3/4 angle", covers: ["side", "angled"], importance: "required", why: "Shows the product's depth and shape." },
  detail: { key: "detail", label: "Close-up of material and finish", covers: ["detail"], importance: "required", why: "Proves quality: texture, stitching, finish, lid seals, buttons." },
  inUse: { key: "in_use", label: "In use / lifestyle", covers: ["lifestyle", "on_model"], importance: "required", why: "Helps shoppers picture owning it and lifts conversion." },
  features: { key: "features", label: "Key features infographic", covers: ["infographic"], importance: "recommended", why: "Explains the top benefits at a glance on mobile (Amazon only: no text on Flipkart images)." },
  size: { key: "size", label: "Size: dimensions or scale", covers: ["dimensions", "scale"], importance: "required", why: "Size doubts are a top reason for returns." },
  inBox: { key: "in_box", label: "What's in the box", covers: ["in_the_box", "packaging"], importance: "recommended", why: "Sets expectations and cuts 'missing part' returns." },
} satisfies Record<string, AngleNeed>;

export const ANGLE_NEEDS: Record<ProductProfile, AngleNeed[]> = {
  general: [NEED.front, NEED.sideOrAngle, NEED.detail, NEED.inUse, NEED.size, NEED.features, NEED.back, NEED.inBox],
  apparel: [
    { ...NEED.front, label: "Front view", covers: ["front", "on_model"], why: "Front view of the garment, on a model or flat." },
    { ...NEED.back, importance: "required", why: "Flipkart needs a back view for clothing." },
    { ...NEED.sideOrAngle, importance: "recommended" },
    { ...NEED.detail, label: "Fabric and print close-up" },
    { key: "on_model", label: "On a model", covers: ["on_model"], importance: "required", why: "Fit and drape are what clothing shoppers check first." },
    { key: "size_chart", label: "Size chart", covers: ["dimensions", "infographic"], importance: "recommended", why: "Cuts size-related returns (Amazon; put the chart in the listing on Flipkart)." },
  ],
  footwear: [
    { ...NEED.front, label: "Front / outer side view" },
    { ...NEED.back, importance: "required", why: "Flipkart needs a back (heel) view for footwear." },
    { key: "angled", label: "3/4 angle", covers: ["angled", "side"], importance: "required", why: "Flipkart needs an angled view for footwear." },
    { key: "top", label: "Top view", covers: ["top"], importance: "required", why: "Shows the opening and the shape of the toe." },
    { key: "sole", label: "Sole", covers: ["bottom"], importance: "required", why: "Shoppers check grip and sole material." },
    { ...NEED.detail, importance: "recommended" },
    { ...NEED.inUse, label: "Worn on feet", importance: "recommended" },
  ],
  accessories: [
    NEED.front,
    { ...NEED.back, importance: "required", why: "Flipkart needs a back view for accessories." },
    { ...NEED.sideOrAngle },
    { ...NEED.detail, label: "Close-up of clasp, finish or stones" },
    { key: "scale", label: "Worn or held, to show size", covers: ["on_model", "scale", "lifestyle"], importance: "required", why: "Size is hard to judge for accessories without a person in the shot." },
    { ...NEED.features, importance: "recommended" },
    NEED.inBox,
  ],
  beauty: [
    NEED.front,
    { ...NEED.back, label: "Back label (ingredients, how to use)", importance: "required", why: "Ingredients and directions are what beauty shoppers zoom into." },
    { ...NEED.detail, label: "Texture or swatch" },
    { ...NEED.inUse, label: "Applied / in use" },
    { ...NEED.features, label: "Benefits infographic", importance: "required" },
    { ...NEED.size, importance: "recommended" },
    NEED.inBox,
  ],
  electronics: [
    NEED.front,
    { ...NEED.back, label: "Back view (ports, buttons)", importance: "required" },
    NEED.sideOrAngle,
    NEED.detail,
    { ...NEED.inBox, importance: "required" },
    { ...NEED.features, importance: "required" },
    NEED.size,
    { ...NEED.inUse, importance: "recommended" },
  ],
};

/** How many images to aim for. */
export const IMAGE_COUNT_TARGET: Record<CreativeMarketplace, { min: number; good: number; note: string }> = {
  amazon: { min: 1, good: 7, note: "Amazon accepts up to 9 images and shows 7 on desktop: aim for at least 7." },
  flipkart: { min: 2, good: 5, note: "Flipkart asks for at least 2 images and prefers 3 or more: aim for 5." },
};

export type AngleCoverage = {
  need: AngleNeed;
  /** Positions of images that cover the need. */
  positions: number[];
};

export type AngleReport = {
  profile: ProductProfile;
  /** Images that have a shot type (from Claude or the team). */
  classified: number;
  unclassified: number;
  coverage: AngleCoverage[];
  missing: AngleNeed[];
  imageCount: number;
  count: Record<CreativeMarketplace, "ok" | "low" | "too_few">;
};

/** Which of the needed angles the SKU's images cover, and which are missing. */
export function angleReport(profile: ProductProfile, images: { position: number; shot_type: ShotType | null }[]): AngleReport {
  const needs = ANGLE_NEEDS[profile];
  const coverage = needs.map((need) => ({
    need,
    positions: images.filter((i) => i.shot_type && need.covers.includes(i.shot_type)).map((i) => i.position),
  }));
  const classified = images.filter((i) => i.shot_type).length;
  const countLevel = (m: CreativeMarketplace) => {
    const t = IMAGE_COUNT_TARGET[m];
    return images.length >= t.good ? "ok" : images.length >= t.min ? "low" : "too_few";
  };
  return {
    profile,
    classified,
    unclassified: images.length - classified,
    coverage,
    missing: coverage.filter((c) => !c.positions.length).map((c) => c.need),
    imageCount: images.length,
    count: { amazon: countLevel("amazon"), flipkart: countLevel("flipkart") },
  };
}

// ---------------------------------------------------------------------------
// What was measured, and what Claude saw
// ---------------------------------------------------------------------------

/** Measured from the pixels by code (see src/lib/images/inspect.ts). */
export type ImageMeasurements = {
  /** Frames in the file: more than 1 is an animated GIF/WebP. */
  frames: number;
  hasAlpha: boolean;
  /** Share (0-1) of the image's edge that has see-through pixels. */
  transparentEdge: number;
  colourSpace: string;
  /** Share (0-1) of edge pixels that are pure white (all channels 252 or more). */
  edgePureWhite: number;
  /** Share (0-1) of edge pixels that are white or nearly white and not tinted. */
  edgeNearWhite: number;
  /** Share (0-1) of edge pixels that are a light neutral grey. */
  edgeLightGrey: number;
  /** The most common edge colour, as "r,g,b". */
  edgeColour: string;
  /** How much of the frame the product fills (0-1, the longer side), when the background is plain; null when it can't be told. */
  fill: number | null;
  /** Average brightness 0-255. */
  brightness: number;
};

export const BACKGROUNDS = ["pure_white", "off_white", "light_grey", "coloured", "scene"] as const;
export const QUALITY_ISSUES = ["blurry", "pixelated", "too_dark", "overexposed", "harsh_shadows", "colour_cast", "distorted", "cluttered"] as const;
export type QualityIssue = (typeof QUALITY_ISSUES)[number];
export const QUALITY_LABELS: Record<QualityIssue, string> = {
  blurry: "Blurry or out of focus",
  pixelated: "Pixelated or low quality",
  too_dark: "Too dark",
  overexposed: "Overexposed / washed out",
  harsh_shadows: "Harsh shadows",
  colour_cast: "Colour cast (colours look off)",
  distorted: "Stretched or distorted",
  cluttered: "Cluttered, product hard to see",
};

/** Claude's review of one image (schema in src/lib/ai/creative-intelligence.ts). */
export type ImageVision = {
  shot_type: ShotType;
  description: string;
  product_visible: boolean;
  background: (typeof BACKGROUNDS)[number];
  text_overlay: boolean;
  text_seen: string;
  logo_or_watermark: boolean;
  badges_or_stickers: boolean;
  border_or_frame: boolean;
  inset_or_collage: boolean;
  illustration_or_mockup: boolean;
  props: boolean;
  product_cut_off: boolean;
  quality_issues: QualityIssue[];
  notes: string;
};

// ---------------------------------------------------------------------------
// Compliance
// ---------------------------------------------------------------------------

export type CheckSeverity = "fail" | "warn";
export type ImageIssue = {
  code: string;
  severity: CheckSeverity;
  /** measured = worked out from the pixels; ai = what Claude saw. */
  basis: "measured" | "ai";
  message: string;
  fix: string;
};
export type ImageVerdict = "pass" | "warn" | "fail";

export type ImageFacts = {
  position: number;
  format: string;
  width: number;
  height: number;
  file_bytes: number;
  measured: ImageMeasurements;
  vision: ImageVision | null;
};

const pct = (v: number) => `${Math.round(v * 100)}%`;
const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Checks one image against one marketplace's rules. Image 1 is the main image. */
export function checkImage(img: ImageFacts, marketplace: CreativeMarketplace): ImageIssue[] {
  const issues: ImageIssue[] = [];
  const add = (code: string, severity: CheckSeverity, basis: ImageIssue["basis"], message: string, fix: string) => issues.push({ code, severity, basis, message, fix });
  const main = img.position === 1;
  const m = img.measured;
  const v = img.vision;
  const longest = Math.max(img.width, img.height);
  const shortest = Math.min(img.width, img.height);
  const fmt = img.format.toLowerCase();

  // --- File: format, size, pixels (measured) ---
  if (marketplace === "amazon") {
    if (!["jpeg", "jpg", "png", "tiff", "tif", "gif"].includes(fmt)) add("format", "fail", "measured", `${fmt.toUpperCase()} files are not accepted by Amazon.`, "Save the image as JPEG (preferred), PNG or TIFF.");
    if (m.frames > 1) add("animated", "fail", "measured", "Animated images are not allowed.", "Upload a single still image.");
    if (longest < 500) add("too_small", "fail", "measured", `Only ${img.width} × ${img.height} px: Amazon rejects images under 500 px on the longest side.`, "Export at 2000 px or more on the longest side.");
    else if (longest < 1000) add("no_zoom", "warn", "measured", `${img.width} × ${img.height} px: under 1000 px, so shoppers can't zoom in.`, "Export at 1600 to 2000 px or more on the longest side so zoom works.");
    if (longest > 10000) add("too_large", "fail", "measured", `${longest} px is over Amazon's 10,000 px limit.`, "Resize to 2000 to 3000 px on the longest side.");
    if (img.file_bytes > MAX_IMAGE_BYTES) add("file_size", "fail", "measured", `The file is ${mb(img.file_bytes)}, over the 10 MB limit.`, "Export as JPEG at 80 to 90% quality.");
  } else {
    if (!["jpeg", "jpg"].includes(fmt)) add("format", "warn", "measured", `Flipkart asks for JPEG images (this is ${fmt.toUpperCase()}).`, "Save the image as JPEG.");
    if (m.frames > 1) add("animated", "fail", "measured", "Animated images are not allowed.", "Upload a single still image.");
    if (shortest < 1000) add("too_small", "warn", "measured", `${img.width} × ${img.height} px: Flipkart asks for at least 1000 × 1000 px.`, "Export at 1000 × 1000 px or more (square works best).");
    if (img.file_bytes > MAX_IMAGE_BYTES) add("file_size", "fail", "measured", `The file is ${mb(img.file_bytes)}: too large to upload.`, "Export as JPEG at 80 to 90% quality.");
  }
  if (img.width / img.height > 2 || img.height / img.width > 2)
    add("aspect", "warn", "measured", `Very ${img.width > img.height ? "wide" : "tall"} image (${img.width} × ${img.height} px): it will show small with big empty bands.`, "Use a square (1:1) canvas, or 4:5 for clothing.");

  // --- Background and fill on the main image (measured) ---
  if (main) {
    if (m.hasAlpha && m.transparentEdge > 0.05) {
      add("transparent", marketplace === "amazon" ? "fail" : "warn", "measured", "The background is see-through (transparent), not white.", "Put the product on a pure white (RGB 255, 255, 255) background and save as JPEG.");
    } else if (marketplace === "amazon") {
      if (m.edgePureWhite >= 0.95) {
        // Pure white: fine.
      } else if (m.edgeNearWhite >= 0.9) {
        add("not_pure_white", "warn", "measured", `The background is nearly white but not pure white (${pct(m.edgePureWhite)} of the edge is RGB 255).`, "Set the background to pure white (RGB 255, 255, 255) in editing.");
      } else {
        add("background", "fail", "measured", `The main image background is not white (only ${pct(m.edgeNearWhite)} of the edge is white; the most common colour is RGB ${m.edgeColour}).`, "Cut the product out and place it on a pure white (RGB 255, 255, 255) background.");
      }
    } else if (m.edgeNearWhite + m.edgeLightGrey < 0.9) {
      add("background", "fail", "measured", `The main image background is not white or light grey (most common colour RGB ${m.edgeColour}).`, "Use a white or light grey background for the main image.");
    }
    if (m.fill !== null && marketplace === "amazon" && m.fill < 0.85) {
      add("fill", m.fill < 0.6 ? "fail" : "warn", "measured", `The product fills only about ${pct(m.fill)} of the frame (Amazon asks for 85% or more).`, "Crop tighter so the product fills at least 85% of the image.");
    } else if (m.fill !== null && marketplace === "flipkart" && m.fill < 0.7) {
      add("fill", "warn", "measured", `The product fills only about ${pct(m.fill)} of the frame: it will look small in search results.`, "Crop tighter so the product fills most of the image.");
    }
  }

  // --- What Claude saw ---
  if (v) {
    if (!v.product_visible) add("no_product", "fail", "ai", "Claude couldn't find a clear product in this image.", "Replace with a clear photo of the product.");
    if (main) {
      if (v.text_overlay) add("text", "fail", "ai", `Text on the main image${v.text_seen ? `: "${v.text_seen.slice(0, 80)}"` : ""}.`, "Remove all added text, offers and claims from the main image.");
      if (v.logo_or_watermark) add("watermark", "fail", "ai", "A logo or watermark has been added on top of the main image.", "Remove added logos and watermarks (a logo printed on the product itself is fine).");
      if (v.badges_or_stickers) add("badges", "fail", "ai", "Badges, stickers or price tags on the main image.", "Remove badges such as 'Best seller', offers and price stickers.");
      if (v.border_or_frame) add("border", "fail", "ai", "The main image has a border or frame.", "Remove the border.");
      if (v.inset_or_collage) add("collage", "fail", "ai", "The main image is a collage or has inset pictures.", "Use one photo of the product alone.");
      if (v.illustration_or_mockup) add("illustration", "fail", "ai", "The main image looks like a drawing, render or mock-up, not a photo.", "Use a real photo of the product.");
      if (v.props) add("props", "warn", "ai", "Props or items not included in the sale are in the main image.", "Show only what the buyer gets.");
      if (v.product_cut_off) add("cut_off", "warn", "ai", "Part of the product is cut off at the edge.", "Show the whole product, with a little white space around it.");
      if (v.background === "scene" || v.background === "coloured") {
        if (!issues.some((i) => i.code === "background" || i.code === "transparent"))
          add("background_ai", "fail", "ai", "Claude sees a coloured or scene background on the main image.", marketplace === "amazon" ? "Use a pure white background." : "Use a white or light grey background.");
      }
    } else if (marketplace === "flipkart") {
      if (v.text_overlay) add("text", "fail", "ai", `Flipkart doesn't allow text on images${v.text_seen ? ` ("${v.text_seen.slice(0, 80)}")` : ""}.`, "Use a version of this image without text, or keep it for Amazon only.");
      if (v.logo_or_watermark) add("watermark", "fail", "ai", "Flipkart doesn't allow watermarks or added logos.", "Remove the watermark or logo.");
      if (v.badges_or_stickers) add("badges", "fail", "ai", "Flipkart doesn't allow price tags, stickers or rating badges.", "Remove them.");
    } else {
      if (v.logo_or_watermark) add("watermark", "warn", "ai", "A watermark or added logo can get the image flagged.", "Remove watermarks; keep branding to the product itself.");
      if (v.badges_or_stickers) add("badges", "warn", "ai", "Badges that look like Amazon's (e.g. 'Best seller', 'Amazon's Choice') or offers are not allowed.", "Remove marketplace-style badges and price offers.");
    }
    for (const q of v.quality_issues) {
      add(`quality_${q}`, "warn", "ai", QUALITY_LABELS[q] + ".", q === "pixelated" ? "Use the original high-resolution file." : "Reshoot or retouch this image.");
    }
  }
  return issues;
}

export function verdictOf(issues: ImageIssue[]): ImageVerdict {
  if (issues.some((i) => i.severity === "fail")) return "fail";
  return issues.length ? "warn" : "pass";
}

/** Same file twice in a SKU's set: duplicates of the main image look careless. */
export function duplicatePositions(images: { position: number; sha256: string }[]) {
  const seen = new Map<string, number>();
  const dups: number[] = [];
  for (const i of [...images].sort((a, b) => a.position - b.position)) {
    if (seen.has(i.sha256)) dups.push(i.position);
    else seen.set(i.sha256, i.position);
  }
  return dups;
}

export type SkuImageSummary = {
  images: number;
  reviewed: number;
  verdict: Record<CreativeMarketplace, { pass: number; warn: number; fail: number; main: ImageVerdict | null }>;
};

/** Counts per marketplace for a SKU's images. */
export function summariseSku(images: ImageFacts[]): SkuImageSummary {
  const verdict = {} as SkuImageSummary["verdict"];
  for (const m of CREATIVE_MARKETPLACES) {
    const v = { pass: 0, warn: 0, fail: 0, main: null as ImageVerdict | null };
    for (const img of images) {
      const r = verdictOf(checkImage(img, m));
      v[r] += 1;
      if (img.position === 1) v.main = r;
    }
    verdict[m] = v;
  }
  return { images: images.length, reviewed: images.filter((i) => i.vision).length, verdict };
}

/** Turns a SKU into a safe path segment and back. */
export const skuParam = (sku: string) => encodeURIComponent(sku);

/** Cleans a typed SKU: trims, folds spaces, max 64 characters. */
export const cleanSku = (sku: string) => sku.replace(/\s+/g, " ").trim().slice(0, 64);

/** Guesses the SKU from a file name like "ST-001_2.jpg" or "SAMPLE-ST-001-main.png", given the brand's SKUs. */
export function guessSkuFromFileName(fileName: string, skus: string[]): string | null {
  const base = fileName.replace(/\.[a-z0-9]+$/i, "").toUpperCase();
  let best: string | null = null;
  for (const sku of skus) {
    const s = sku.toUpperCase();
    if (base.includes(s) && (!best || s.length > best.length)) best = sku;
  }
  return best;
}
