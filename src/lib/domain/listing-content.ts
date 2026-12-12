// Listing & Content: the rule-based half of the agent.
// Pure code (no AI): which product facts Claude may use, marketplace style
// checks on a draft, a guard that flags numbers not found in the product
// data, and the CSV export. Runs the same on the server, in the browser and
// in tests.

import { ATTRIBUTES, attributeLabel, type ProductDetails } from "./product-intelligence";
import { LISTING_MARKETPLACES, LISTING_TEMPLATES, MANDATORY_DECLARATIONS, RULE_BASIS_LABELS, repeatedTitleWords, type ListingMarketplace } from "./marketplace-templates";

// ---------------------------------------------------------------------------
// Content shape
// ---------------------------------------------------------------------------

export type AplusModule = { heading: string; copy: string; image_idea: string };

export type ListingContent = {
  amazon_title: string;
  flipkart_title: string;
  /** Always five, in order. Empty strings for blanks. */
  bullets: string[];
  description: string;
  /** Amazon backend search terms: space-separated, no commas, no words already in the title. */
  backend_keywords: string;
  aplus_brief: { headline: string; modules: AplusModule[] };
  /** Details the copy would need that weren't in the data, for the team to ask the brand. */
  facts_needed: string[];
};

export const BULLET_COUNT = 5;
export const MAX_APLUS_MODULES = 5;

export const LIMITS = {
  title: 200,
  bullet: 250,
  description: 2000,
  backendKeywordBytes: 249,
} as const;

export const LISTING_STATUS_LABELS = { none: "Not written", draft: "Pending approval", approved: "Approved" } as const;
export type ListingStatus = keyof typeof LISTING_STATUS_LABELS;

const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Keeps the shape fixed whatever the source: exactly five bullets, trimmed text, capped lengths. */
export function normaliseContent(input: Partial<Omit<ListingContent, "backend_keywords">> & { backend_keywords?: string | string[] }): ListingContent {
  const bullets = (input.bullets ?? []).map((b) => clean(b, 1000)).filter(Boolean).slice(0, BULLET_COUNT);
  while (bullets.length < BULLET_COUNT) bullets.push("");
  const keywords = Array.isArray(input.backend_keywords) ? input.backend_keywords.join(" ") : (input.backend_keywords ?? "");
  return {
    amazon_title: clean(input.amazon_title, 500),
    flipkart_title: clean(input.flipkart_title, 500),
    bullets,
    description: typeof input.description === "string" ? input.description.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, 5000) : "",
    backend_keywords: clean(keywords.replace(/[,;]+/g, " "), 1000),
    aplus_brief: {
      headline: clean(input.aplus_brief?.headline, 300),
      modules: (input.aplus_brief?.modules ?? [])
        .map((m) => ({ heading: clean(m?.heading, 200), copy: clean(m?.copy, 1000), image_idea: clean(m?.image_idea, 500) }))
        .filter((m) => m.heading || m.copy || m.image_idea)
        .slice(0, MAX_APLUS_MODULES),
    },
    facts_needed: (input.facts_needed ?? []).map((f) => clean(f, 200)).filter(Boolean).slice(0, 10),
  };
}

// ---------------------------------------------------------------------------
// Facts: the only product information Claude may use
// ---------------------------------------------------------------------------

export type ProductFacts = Record<string, unknown>;

type PiInsight = { marketplace_category?: string; product_type?: string; inferred_attributes?: { attribute: string; value: string }[] } | null;

/**
 * The product facts sent to Claude, taken from the analysed sheet and the
 * Product Intelligence note. Prices, stock and image links are left out:
 * listing copy shouldn't mention them, and leaving them out means a price
 * change doesn't force new copy.
 */
export function listingFactsFor(d: Omit<ProductDetails, "unparsed">, brandName: string, insight: PiInsight): ProductFacts {
  const clip = (s: string | undefined, max: number) => (s && s.length > max ? `${s.slice(0, max)}…` : s);
  const facts: ProductFacts = {
    sku: d.sku,
    current_title: d.name,
    brand: d.brand || brandName,
    category: d.category,
    marketplace_category: insight?.marketplace_category || undefined,
    product_type: insight?.product_type || undefined,
    current_description: clip(d.description, 2000),
    current_bullets: (d.bullets ?? []).slice(0, 10).map((b) => clip(b, 400)),
    colour: d.colour,
    size: d.size,
    material: clip(d.material, 300),
    net_quantity: d.net_quantity,
    weight: d.weight,
    dimensions: d.dimensions,
    country_of_origin: d.country_of_origin,
    existing_keywords: clip(d.keywords, 500),
    other_details: Object.keys(d.extra ?? {}).length ? d.extra : undefined,
    details_found_in_text: insight?.inferred_attributes?.length
      ? Object.fromEntries(insight.inferred_attributes.map((a) => [a.attribute, a.value]))
      : undefined,
  };
  for (const [k, v] of Object.entries(facts)) {
    if (v === undefined || v === "" || (Array.isArray(v) && v.length === 0)) delete facts[k];
  }
  return facts;
}

/** Human-readable label for a fact key on the review page. */
export const factLabel = (key: string) =>
  ({
    sku: "SKU",
    current_title: "Current title",
    brand: "Brand",
    category: "Category (sheet)",
    marketplace_category: "Marketplace category (AI)",
    product_type: "Product type (AI)",
    current_description: "Current description",
    current_bullets: "Current bullet points",
    colour: "Colour",
    size: "Size",
    material: "Material",
    net_quantity: "Net quantity",
    weight: "Weight",
    dimensions: "Dimensions",
    country_of_origin: "Country of origin",
    existing_keywords: "Existing keywords",
    other_details: "Other columns",
    details_found_in_text: "Details found in the text",
  })[key] ?? key;

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

export type ContentWarning = { field: string; message: string };

const PROMO_WORDS = /\b(best ?seller|best|cheapest|sale|free|offer|discount|deal|limited time|hot|guaranteed?|no ?1|#1|top rated)\b/i;
const CLAIM_WORDS = /\b(cures?|treats?|prevents?|clinically proven|dermatologically tested|certified|fda|iso ?\d+|bis|organic|100% natural|chemical[- ]free|toxin[- ]free|eco[- ]friendly|biodegradable|waterproof|warranty|guarantee)\b/gi;

const flatten = (c: ListingContent) =>
  [c.amazon_title, c.flipkart_title, ...c.bullets, c.description, c.aplus_brief.headline, ...c.aplus_brief.modules.flatMap((m) => [m.heading, m.copy])].join("\n");

const normaliseNumber = (n: string) => String(Number(n.replace(/,/g, "")));

/**
 * Numbers in the copy (sizes, counts, percentages, years) that don't appear
 * anywhere in the product facts. Claude is told not to invent facts; this
 * catches the slips so a reviewer checks them.
 */
export function unsupportedNumbers(content: ListingContent, facts: ProductFacts): string[] {
  const known = new Set((JSON.stringify(facts).match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map(normaliseNumber));
  const found = new Set<string>();
  for (const m of flatten(content).matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const n = normaliseNumber(m[0]);
    // Single digits ("5 bullet points", "2-in-1") are too common to flag.
    if (Number(n) < 10 && !n.includes(".")) continue;
    if (!known.has(n)) found.add(m[0].replace(/,$/, ""));
  }
  return [...found].slice(0, 10);
}

/** Claim words (certified, organic, waterproof...) that the facts don't mention. */
export function unsupportedClaims(content: ListingContent, facts: ProductFacts): string[] {
  const factText = JSON.stringify(facts).toLowerCase();
  const found = new Set<string>();
  for (const m of flatten(content).matchAll(CLAIM_WORDS)) {
    const word = m[0].toLowerCase();
    if (!factText.includes(word)) found.add(word);
  }
  return [...found].slice(0, 10);
}

const byteLength = (s: string) => new TextEncoder().encode(s).length;

/**
 * Checks one marketplace's template on a draft: title length, banned
 * characters, word repeats, brand position, bullets and backend keywords.
 * Amazon and Flipkart rules are kept separate (see marketplace-templates.ts).
 */
export function checkForMarketplace(content: ListingContent, facts: ProductFacts, marketplace: ListingMarketplace): ContentWarning[] {
  const t = LISTING_TEMPLATES[marketplace];
  const w: ContentWarning[] = [];
  const field = t.titleField;
  const label = `${t.label} title`;
  const title = content[field];
  const brand = typeof facts.brand === "string" ? facts.brand.trim() : "";
  if (!title) w.push({ field, message: `${label} is empty.` });
  else {
    if (title.length > t.titleMax)
      w.push({ field, message: `${label} is ${title.length} characters; keep it under ${t.titleMax} (${RULE_BASIS_LABELS[t.titleMaxBasis].toLowerCase()}).` });
    const promo = title.match(PROMO_WORDS);
    if (promo) w.push({ field, message: `${label} contains "${promo[0]}". Promotional words aren't allowed in titles.` });
    const withoutBrand = brand ? title.split(brand).join(" ") : title;
    const bad = withoutBrand.match(new RegExp(t.titleBannedChars.source, "g"));
    if (bad) w.push({ field, message: `${label} has characters ${t.label} rejects: ${[...new Set(bad)].join(" ")}.` });
    if (t.titleMaxWordRepeats) {
      const repeats = repeatedTitleWords(title, t.titleMaxWordRepeats);
      if (repeats.length) w.push({ field, message: `${label} repeats ${repeats.map((r) => `"${r}"`).join(", ")} more than ${t.titleMaxWordRepeats} times.` });
    }
    if (t.brandFirst && brand && !title.toLowerCase().startsWith(brand.toLowerCase())) {
      w.push({ field, message: `${t.label} titles should start with the brand name (${brand}).` });
    }
  }
  content.bullets.forEach((b, i) => {
    if (b.length > t.bulletMax) w.push({ field: "bullets", message: `${t.label}: ${t.bulletLabel.toLowerCase()} ${i + 1} is ${b.length} characters; keep each under ${t.bulletMax}.` });
  });
  if (content.description.length > t.descriptionMax)
    w.push({ field: "description", message: `${t.label}: description is ${content.description.length} characters; keep it under ${t.descriptionMax}.` });
  if (t.backendKeywords) {
    const kwBytes = byteLength(content.backend_keywords);
    if (kwBytes > LIMITS.backendKeywordBytes)
      w.push({ field: "backend_keywords", message: `Backend keywords are ${kwBytes} bytes; Amazon ignores them above ${LIMITS.backendKeywordBytes}.` });
  }
  return w;
}

/** Both marketplace templates, shared content checks and the fact guard. Empty when the draft looks fine. */
export function checkListing(content: ListingContent, facts: ProductFacts): ContentWarning[] {
  const w: ContentWarning[] = [];
  for (const m of LISTING_MARKETPLACES) w.push(...checkForMarketplace(content, facts, m));

  const filled = content.bullets.filter(Boolean);
  if (filled.length < BULLET_COUNT) w.push({ field: "bullets", message: `${filled.length} of ${BULLET_COUNT} bullet points are filled.` });
  if (!content.description) w.push({ field: "description", message: "Description is empty." });

  const numbers = unsupportedNumbers(content, facts);
  if (numbers.length) w.push({ field: "facts", message: `Check these numbers against the product: ${numbers.join(", ")}. They are not in the sheet.` });
  const claims = unsupportedClaims(content, facts);
  if (claims.length) w.push({ field: "facts", message: `Check these claims with the brand: ${claims.join(", ")}. The sheet doesn't mention them.` });
  return w;
}

// ---------------------------------------------------------------------------
// Missing details to ask the brand for
// ---------------------------------------------------------------------------

const LEGAL_KEYS = new Set<string>(MANDATORY_DECLARATIONS.map((d) => d.key));
const REQUIRED_KEYS = new Set<string>(ATTRIBUTES.filter((a) => a.importance === "required").map((a) => a.key));

/**
 * What to ask the brand for one SKU, in plain words. Required sheet fields,
 * legally required declarations, recommended fields the AI marked as
 * relevant for this product, and details the listing writer needed.
 * ElevanX never fills these in itself.
 */
export function missingDetailsFor(input: { missing: string[]; relevantMissing?: string[] | null; factsNeeded?: string[] | null }): string[] {
  const relevant = new Set(input.relevantMissing ?? []);
  const out: string[] = [];
  for (const key of input.missing) {
    if (key === "sku" || key === "name") continue;
    if (LEGAL_KEYS.has(key)) out.push(`${attributeLabel(key)} (required by law)`);
    else if (REQUIRED_KEYS.has(key) || relevant.has(key)) out.push(attributeLabel(key));
  }
  for (const f of input.factsNeeded ?? []) {
    if (!out.some((o) => o.toLowerCase().startsWith(f.toLowerCase()))) out.push(f);
  }
  return out;
}

// ---------------------------------------------------------------------------
// CSV export: one file per marketplace
// ---------------------------------------------------------------------------

export type CatalogueRow = {
  sku: string;
  name: string;
  status: "draft" | "approved";
  content: ListingContent;
  approved_at: string | null;
  /** AI-suggested marketplace category from Product Intelligence. */
  category: string | null;
  attributes: [string, string][];
  missing: string[];
};

const ATTRIBUTE_FACTS = ["colour", "size", "material", "net_quantity", "weight", "dimensions", "country_of_origin"] as const;

/** Product attributes from the facts, as label/value pairs. Only values the brand gave. */
export function attributesFromFacts(facts: ProductFacts): [string, string][] {
  const out: [string, string][] = [];
  for (const key of ATTRIBUTE_FACTS) {
    const v = facts[key];
    if (typeof v === "string" || typeof v === "number") out.push([factLabel(key), String(v)]);
  }
  for (const key of ["details_found_in_text", "other_details"] as const) {
    const obj = facts[key];
    if (obj && typeof obj === "object") for (const [k, v] of Object.entries(obj)) if (typeof v === "string" || typeof v === "number") out.push([k, String(v)]);
  }
  return out;
}

export function catalogueHeaders(marketplace: ListingMarketplace): string[] {
  const t = LISTING_TEMPLATES[marketplace];
  return [
    "SKU",
    "Product name (sheet)",
    "Status",
    "Marketplace category (AI suggestion)",
    `${t.label} title`,
    ...Array.from({ length: BULLET_COUNT }, (_, i) => `${t.bulletLabel} ${i + 1}`),
    "Description",
    t.backendKeywords ? "Backend search terms" : "Search keywords (reference)",
    "Attributes",
    "Image brief",
    ...(marketplace === "amazon" ? ["A+ content brief"] : []),
    "Details needed from brand",
    "Approved on",
  ];
}

/** @deprecated name kept for older imports; the Amazon export headers. */
export const EXPORT_HEADERS = catalogueHeaders("amazon");

export function aplusToText(brief: ListingContent["aplus_brief"]) {
  return brief.modules
    .map((m, i) => `${i + 1}. ${m.heading}: ${m.copy}${m.image_idea ? ` [Image: ${m.image_idea}]` : ""}`)
    .join("\n");
}

/** Main image and infographic ideas, taken from the A+ brief's image notes. */
export function imageBrief(brief: ListingContent["aplus_brief"]) {
  return brief.modules
    .filter((m) => m.image_idea)
    .map((m, i) => `${i === 0 ? "Main/hero" : `Image ${i + 1}`}: ${m.image_idea}`)
    .join("\n");
}

const csvCell = (v: string) => {
  // Cells starting with = + - @ are run as formulas by Excel; prefix them so they stay text.
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export const toCsv = (lines: string[][]) => "\uFEFF" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n") + "\r\n";

/** One marketplace's catalogue as CSV text, with a BOM so Excel opens ₹ and Hindi text correctly. */
export function catalogueToCsv(rows: CatalogueRow[], marketplace: ListingMarketplace) {
  const t = LISTING_TEMPLATES[marketplace];
  const lines = [catalogueHeaders(marketplace)];
  for (const r of rows) {
    const c = r.content;
    lines.push([
      r.sku,
      r.name,
      r.status === "approved" ? "Approved" : "Pending approval",
      r.category ?? "",
      c[t.titleField],
      ...Array.from({ length: BULLET_COUNT }, (_, i) => c.bullets[i] ?? ""),
      c.description,
      c.backend_keywords,
      r.attributes.map(([k, v]) => `${k}: ${v}`).join("; "),
      imageBrief(c.aplus_brief),
      ...(marketplace === "amazon" ? [[c.aplus_brief.headline, aplusToText(c.aplus_brief)].filter(Boolean).join("\n")] : []),
      r.missing.join("; "),
      r.approved_at ? r.approved_at.slice(0, 10) : "",
    ]);
  }
  return toCsv(lines);
}

/** A sheet the brand can fill in: one row per SKU with details still missing. */
export function missingDetailsToCsv(rows: { sku: string; name: string; missing: string[] }[]) {
  return toCsv([["SKU", "Product name", "Details needed", "Your answer"], ...rows.filter((r) => r.missing.length).map((r) => [r.sku, r.name, r.missing.join("; "), ""])]);
}

/** Plain-text list for a portal request, kept under the request's 4000 character limit. */
export function missingDetailsText(rows: { sku: string; missing: string[] }[], limit = 3600) {
  const need = rows.filter((r) => r.missing.length);
  const lines: string[] = [];
  let used = 0;
  for (const r of need) {
    const line = `${r.sku}: ${r.missing.join(", ")}`;
    if (used + line.length + 1 > limit) break;
    lines.push(line);
    used += line.length + 1;
  }
  const more = need.length - lines.length;
  return lines.join("\n") + (more > 0 ? `\n…and ${more} more SKU${more === 1 ? "" : "s"} (see the attached sheet).` : "");
}
