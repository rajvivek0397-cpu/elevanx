// Product Intelligence: the rule-based half of the agent.
// Everything here is plain code (no AI): reading a SKU sheet, pulling out
// product details, flagging missing attributes and listing problems, and
// scoring each SKU. It is pure so it runs the same in the browser preview,
// on the server and in tests. Claude only interprets the results afterwards.

import { normalizeSku } from "./format";

// ---------------------------------------------------------------------------
// Attributes
// ---------------------------------------------------------------------------

export type AttributeKey =
  | "sku"
  | "name"
  | "category"
  | "brand"
  | "mrp"
  | "selling_price"
  | "description"
  | "bullets"
  | "images"
  | "hsn_code"
  | "gst_rate"
  | "barcode"
  | "weight"
  | "dimensions"
  | "colour"
  | "size"
  | "material"
  | "net_quantity"
  | "country_of_origin"
  | "manufacturer"
  | "keywords"
  | "stock";

export type AttributeDef = {
  key: AttributeKey;
  label: string;
  /** required: marketplaces won't list without it. recommended: helps conversion and search. */
  importance: "required" | "recommended";
  /** Share of the completeness score. */
  weight: number;
  /** Header names we accept, compared lower-case with spaces and punctuation removed. */
  aliases: string[];
};

export const ATTRIBUTES: AttributeDef[] = [
  { key: "sku", label: "SKU", importance: "required", weight: 0, aliases: ["sku", "skuid", "skucode", "sellersku", "itemcode", "productcode", "styleid", "articleno", "articlenumber", "itemsku"] },
  { key: "name", label: "Product title", importance: "required", weight: 10, aliases: ["name", "productname", "title", "producttitle", "itemname", "itemtitle", "listingtitle"] },
  { key: "category", label: "Category", importance: "required", weight: 6, aliases: ["category", "productcategory", "subcategory", "producttype", "itemtype", "vertical"] },
  { key: "brand", label: "Brand name", importance: "required", weight: 4, aliases: ["brand", "brandname"] },
  { key: "mrp", label: "MRP", importance: "required", weight: 6, aliases: ["mrp", "maximumretailprice", "listprice", "mrprs", "mrpinr"] },
  { key: "selling_price", label: "Selling price", importance: "required", weight: 6, aliases: ["sellingprice", "sp", "price", "saleprice", "offerprice", "yourprice", "sellingpricers", "sellingpriceinr"] },
  { key: "description", label: "Description", importance: "required", weight: 10, aliases: ["description", "productdescription", "longdescription", "itemdescription", "details"] },
  { key: "bullets", label: "Bullet points", importance: "required", weight: 10, aliases: ["bulletpoints", "bullets", "keyfeatures", "features", "highlights"] },
  { key: "images", label: "Images", importance: "required", weight: 10, aliases: ["images", "imageurls", "imagelinks", "mainimage", "mainimageurl", "photos"] },
  { key: "hsn_code", label: "HSN code", importance: "required", weight: 5, aliases: ["hsn", "hsncode", "hsnsac", "hsnsaccode"] },
  { key: "gst_rate", label: "GST rate", importance: "required", weight: 4, aliases: ["gst", "gstrate", "gstpercent", "gstpercentage", "taxrate", "taxcode"] },
  { key: "weight", label: "Weight", importance: "required", weight: 4, aliases: ["weight", "productweight", "itemweight", "shippingweight", "weightkg", "weightg", "weightgrams", "packageweight"] },
  { key: "dimensions", label: "Dimensions", importance: "required", weight: 4, aliases: ["dimensions", "productdimensions", "packagedimensions", "sizelxwxh", "lxwxh", "dimension"] },
  { key: "country_of_origin", label: "Country of origin", importance: "required", weight: 3, aliases: ["countryoforigin", "origin", "madein", "coo"] },
  { key: "manufacturer", label: "Manufacturer details", importance: "required", weight: 3, aliases: ["manufacturer", "manufacturername", "manufacturerdetails", "manufactureraddress", "packer", "packerdetails", "importer"] },
  { key: "barcode", label: "Barcode (EAN/UPC)", importance: "recommended", weight: 3, aliases: ["ean", "upc", "gtin", "barcode", "eancode", "upccode", "isbn"] },
  { key: "colour", label: "Colour", importance: "recommended", weight: 2, aliases: ["colour", "color", "colourname", "colorname", "shade"] },
  { key: "size", label: "Size", importance: "recommended", weight: 2, aliases: ["size", "sizename", "variantsize"] },
  { key: "material", label: "Material", importance: "recommended", weight: 2, aliases: ["material", "fabric", "materialtype", "materialcomposition", "ingredients"] },
  { key: "net_quantity", label: "Net quantity", importance: "recommended", weight: 2, aliases: ["netquantity", "netqty", "quantityperpack", "packof", "packsize", "netcontent", "volume"] },
  { key: "keywords", label: "Search keywords", importance: "recommended", weight: 2, aliases: ["keywords", "searchterms", "searchkeywords", "backendkeywords", "tags"] },
  { key: "stock", label: "Stock", importance: "recommended", weight: 2, aliases: ["stock", "quantity", "qty", "inventory", "availablequantity", "stockqty", "inventoryquantity"] },
];

const ATTRIBUTE_BY_KEY = new Map(ATTRIBUTES.map((a) => [a.key, a]));
export const attributeLabel = (key: string) => ATTRIBUTE_BY_KEY.get(key as AttributeKey)?.label ?? key;

/** Attributes that count towards completeness (SKU is the row's identity, not a detail). */
export const SCORED_ATTRIBUTES = ATTRIBUTES.filter((a) => a.weight > 0);
const TOTAL_WEIGHT = SCORED_ATTRIBUTES.reduce((s, a) => s + a.weight, 0);

/** Record key carrying the row's line number in the original sheet. */
export const LINE_KEY = "__line";

const squash = (h: string) => h.toLowerCase().replace(/[\s_\-().:/#%₹]/g, "");

export type ColumnMapping = {
  /** Single-value attributes -> the sheet column they come from. */
  fields: Partial<Record<AttributeKey, string>>;
  /** Columns that each hold one bullet point (Bullet 1..5, Key feature 1..). */
  bulletColumns: string[];
  /** Columns that each hold one or more image links. */
  imageColumns: string[];
  /** Columns we didn't recognise. Kept as extra details (some are still useful to the AI). */
  unmapped: string[];
};

/** Maps a sheet's headers to ElevanX attributes. */
export function mapColumns(headers: string[]): ColumnMapping {
  const fields: ColumnMapping["fields"] = {};
  const bulletColumns: string[] = [];
  const imageColumns: string[] = [];
  const unmapped: string[] = [];

  for (const header of headers) {
    const key = squash(header);
    if (!key) continue;

    // A list column ("Bullet points", "Image URLs") holds several values in one cell.
    const def = ATTRIBUTES.find((a) => a.aliases.includes(key) && !fields[a.key]);
    if (def) {
      fields[def.key] = header;
      continue;
    }
    // One value per column: "Bullet 1".."Bullet 5", "Image URL 1", "Main image".
    if (/^(bullet(point)?|keyfeature|feature|highlight)\d+$/.test(key)) {
      bulletColumns.push(header);
      continue;
    }
    if (/^(main|other|additional|alt)?(image|img|photo|picture)(url|link)?\d*(url|link)?$/.test(key)) {
      imageColumns.push(header);
      continue;
    }
    // Weight headers often carry a unit: "Weight (kg)", "Item weight in grams".
    if (!fields.weight && /^(product|item|package|shipping)?weight/.test(key)) {
      fields.weight = header;
      continue;
    }
    // Length / width / height columns stay unmapped and are combined into dimensions later.
    unmapped.push(header);
  }
  return { fields, bulletColumns, imageColumns, unmapped };
}

export const REQUIRED_COLUMNS: AttributeKey[] = ["sku", "name"];

export function missingRequiredColumns(mapping: ColumnMapping) {
  return REQUIRED_COLUMNS.filter((k) => !mapping.fields[k]);
}

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

/** One SKU's details, cleaned up and keyed by ElevanX attribute names. */
export type ProductDetails = {
  sku: string;
  name: string;
  category?: string;
  brand?: string;
  mrp?: number;
  selling_price?: number;
  description?: string;
  bullets: string[];
  images: string[];
  hsn_code?: string;
  gst_rate?: number;
  barcode?: string;
  weight?: string;
  dimensions?: string;
  colour?: string;
  size?: string;
  material?: string;
  net_quantity?: string;
  country_of_origin?: string;
  manufacturer?: string;
  keywords?: string;
  stock?: number;
  /** Raw values that didn't parse (e.g. "N/A" as a price), for the issue list. */
  unparsed: Partial<Record<"mrp" | "selling_price" | "gst_rate" | "stock", string>>;
  /** Unrecognised columns, trimmed. */
  extra: Record<string, string>;
};

const MAX_TEXT = 5000;
const EMPTY_VALUES = new Set(["", "-", "--", "na", "n/a", "nil", "none", "null", "tbd", "0.0"]);

function text(value: unknown, max = MAX_TEXT): string | undefined {
  if (value === null || value === undefined) return undefined;
  const s = (value instanceof Date ? value.toISOString().slice(0, 10) : String(value)).replace(/\s+/g, " ").trim();
  if (EMPTY_VALUES.has(s.toLowerCase())) return undefined;
  return s.slice(0, max);
}

/** "₹1,299.00", "Rs. 1299", "INR 1299", "1299 INR", 1299 -> 1299; "(50)" -> -50. */
export function parseNumber(value: unknown): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  const s = text(value);
  if (!s) return undefined;
  let cleaned = s
    .replace(/^[-–]$/, "")
    .replace(/^(₹|rs\.?|inr|\$|usd|€|£)\s*/i, "")
    .replace(/\s*(₹|rs\.?|inr|usd)$/i, "")
    .replace(/[,%\s]/g, "");
  // Accounting style negatives: (123.45)
  const paren = /^\((.*)\)$/.exec(cleaned);
  if (paren) cleaned = `-${paren[1]}`;
  if (!/^[-+]?(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) return undefined;
  return Number(cleaned);
}

/** Splits a cell that may hold several links or bullets. */
function splitList(value: string, kind: "images" | "bullets") {
  const parts = kind === "images" ? value.split(/[\s,;|]+/) : value.split(/\s*(?:\n|\||•|;|•)\s*/);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export function extractDetails(raw: Record<string, unknown>, mapping: ColumnMapping): ProductDetails {
  const get = (k: AttributeKey, max?: number) => {
    const col = mapping.fields[k];
    return col ? text(raw[col], max) : undefined;
  };
  const unparsed: ProductDetails["unparsed"] = {};
  const num = (k: "mrp" | "selling_price" | "gst_rate" | "stock") => {
    const col = mapping.fields[k];
    if (!col) return undefined;
    const n = parseNumber(raw[col]);
    const t = text(raw[col], 60);
    if (n === undefined && t) unparsed[k] = t;
    return n;
  };

  const bullets: string[] = [];
  const bulletCol = mapping.fields.bullets;
  for (const col of bulletCol ? [bulletCol, ...mapping.bulletColumns] : mapping.bulletColumns) {
    const v = text(raw[col], 1000);
    if (!v) continue;
    bullets.push(...(mapping.bulletColumns.includes(col) ? [v] : splitList(v, "bullets")));
  }

  const images: string[] = [];
  const imageCol = mapping.fields.images;
  for (const col of imageCol ? [imageCol, ...mapping.imageColumns] : mapping.imageColumns) {
    const v = text(raw[col], 4000);
    if (v) images.push(...splitList(v, "images"));
  }

  const extra: Record<string, string> = {};
  for (const col of mapping.unmapped.slice(0, 15)) {
    const v = text(raw[col], 200);
    if (v) extra[col.slice(0, 60)] = v;
  }

  // Dimensions may be split over Length / Width / Height columns.
  let dimensions = get("dimensions", 120);
  if (!dimensions) {
    const parts = mapping.unmapped
      .filter((c) => /^(length|width|breadth|height|depth)/.test(squash(c)))
      .map((c) => text(raw[c], 30))
      .filter(Boolean);
    if (parts.length >= 2) dimensions = parts.join(" x ");
  }

  return {
    sku: get("sku", 64) ?? "",
    name: get("name", 500) ?? "",
    category: get("category", 120),
    brand: get("brand", 120),
    mrp: num("mrp"),
    selling_price: num("selling_price"),
    description: get("description"),
    bullets: bullets.slice(0, 10),
    images: Array.from(new Set(images)).slice(0, 20),
    hsn_code: get("hsn_code", 20)?.replace(/\s/g, ""),
    gst_rate: num("gst_rate"),
    barcode: get("barcode", 20)?.replace(/\s/g, ""),
    weight: get("weight", 60),
    dimensions,
    colour: get("colour", 60),
    size: get("size", 60),
    material: get("material", 200),
    net_quantity: get("net_quantity", 60),
    country_of_origin: get("country_of_origin", 60),
    manufacturer: get("manufacturer", 300),
    keywords: get("keywords", 1000),
    stock: num("stock"),
    unparsed,
    extra,
  };
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

export type Severity = "critical" | "warning" | "info";

export type IssueCode =
  | "duplicate_sku"
  | "duplicate_title"
  | "title_short"
  | "title_long"
  | "title_caps"
  | "title_promo"
  | "description_short"
  | "bullets_few"
  | "images_few"
  | "image_link_invalid"
  | "price_above_mrp"
  | "price_unreadable"
  | "discount_deep"
  | "no_discount"
  | "hsn_invalid"
  | "gst_unusual"
  | "barcode_invalid"
  | "out_of_stock";

export type Issue = { code: IssueCode; severity: Severity; message: string };

/** Plain-language title and the fix, shown on the results page. */
export const ISSUE_INFO: Record<IssueCode, { title: string; fix: string; severity: Severity }> = {
  duplicate_sku: { title: "Duplicate SKU", fix: "Give every product its own SKU code.", severity: "critical" },
  duplicate_title: { title: "Same title as another SKU", fix: "Add the variant (size, colour, pack) to the title so each listing is distinct.", severity: "warning" },
  title_short: { title: "Title too short", fix: "Write 80 to 150 characters: brand, product type, key feature, size or pack.", severity: "warning" },
  title_long: { title: "Title over 200 characters", fix: "Trim to under 200 characters. Marketplaces cut or reject longer titles.", severity: "warning" },
  title_caps: { title: "Title in capital letters", fix: "Use normal capitalisation. All-caps titles break marketplace style rules.", severity: "warning" },
  title_promo: { title: "Promotional words in title", fix: "Remove words like 'best', 'sale' or 'free'. Marketplaces don't allow them in titles.", severity: "warning" },
  description_short: { title: "Description too short", fix: "Write at least 150 characters covering use, benefits and what's in the box.", severity: "warning" },
  bullets_few: { title: "Fewer than 3 bullet points", fix: "Add 5 bullet points, each starting with the benefit.", severity: "warning" },
  images_few: { title: "Fewer than 4 images", fix: "Add at least 5 images: white-background main image, angles, scale, details and lifestyle.", severity: "warning" },
  image_link_invalid: { title: "Image link isn't a web link", fix: "Use full https:// links to the images, or upload images separately.", severity: "warning" },
  price_above_mrp: { title: "Selling price above MRP", fix: "Selling above the printed MRP is not allowed in India. Fix the price or the MRP.", severity: "critical" },
  price_unreadable: { title: "Price or number can't be read", fix: "Use plain numbers for MRP, selling price, GST and stock.", severity: "critical" },
  discount_deep: { title: "Discount of 70% or more", fix: "Check the MRP. Very deep discounts look inflated and may be flagged.", severity: "warning" },
  no_discount: { title: "No discount on MRP", fix: "Consider a small launch discount; listings with a visible saving tend to convert better.", severity: "info" },
  hsn_invalid: { title: "HSN code looks wrong", fix: "HSN codes are 4, 6 or 8 digits. Check with the brand's GST filings.", severity: "warning" },
  gst_unusual: { title: "Unusual GST rate", fix: "Check the GST rate for this HSN code.", severity: "warning" },
  barcode_invalid: { title: "Barcode check digit fails", fix: "Check the EAN/UPC. A wrong barcode blocks listing on most marketplaces.", severity: "warning" },
  out_of_stock: { title: "Out of stock", fix: "Restock or hide the listing so it doesn't lose ranking.", severity: "info" },
};

// Selling claims marketplaces don't allow in titles. Product words like "hot and
// cold" or "BPA free" are fine, so only the promotional phrases are matched.
const PROMO_WORDS = /\b(best ?sell(?:er|ing)|best|cheapest|on sale|sale|free (?:shipping|delivery|gift)|offer|discount|deal|limited time|hot deal|guaranteed?|no ?1)\b|#1\b/i;
const KNOWN_GST_RATES = new Set([0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 12, 18, 28, 40]);

/** EAN-8, UPC-A (12), EAN-13 and GTIN-14 check digit. */
export function isValidGtin(code: string) {
  if (!/^\d{8}$|^\d{12,14}$/.test(code)) return false;
  const digits = code.split("").map(Number);
  const check = digits.pop()!;
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

const has = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== "");

export type SkuAnalysis = {
  line: number;
  details: ProductDetails;
  missing: AttributeKey[];
  issues: Issue[];
  /** Share of weighted attributes present, 0-100. */
  completeness: number;
  /** Completeness adjusted for problems, 0-100. The headline per-SKU score. */
  readiness: number;
};

function checkSku(d: ProductDetails): Issue[] {
  const issues: Issue[] = [];
  const add = (code: IssueCode, message: string) => issues.push({ code, severity: ISSUE_INFO[code].severity, message });

  if (d.name) {
    if (d.name.length < 40) add("title_short", `Title is ${d.name.length} characters.`);
    if (d.name.length > 200) add("title_long", `Title is ${d.name.length} characters.`);
    const letters = d.name.replace(/[^A-Za-z]/g, "");
    if (letters.length >= 12 && letters === letters.toUpperCase()) add("title_caps", "Title is all capitals.");
    const promo = d.name.match(PROMO_WORDS);
    if (promo) add("title_promo", `Title contains "${promo[0]}".`);
  }
  if (d.description && d.description.length < 150) add("description_short", `Description is ${d.description.length} characters.`);
  if (d.bullets.length > 0 && d.bullets.length < 3) add("bullets_few", `${d.bullets.length} bullet point${d.bullets.length === 1 ? "" : "s"}.`);
  if (d.images.length > 0 && d.images.length < 4) add("images_few", `${d.images.length} image${d.images.length === 1 ? "" : "s"}.`);
  const badLinks = d.images.filter((u) => !/^https?:\/\/\S+$/i.test(u));
  if (badLinks.length) add("image_link_invalid", `${badLinks.length} image value${badLinks.length === 1 ? " is" : "s are"} not a web link.`);

  const unreadable = Object.keys(d.unparsed);
  if (unreadable.length) add("price_unreadable", `Can't read: ${unreadable.map(attributeLabel).join(", ")}.`);
  if (d.mrp !== undefined && d.selling_price !== undefined && d.mrp > 0) {
    if (d.selling_price > d.mrp) add("price_above_mrp", `Selling price ₹${d.selling_price} is above MRP ₹${d.mrp}.`);
    else {
      const discount = Math.round(((d.mrp - d.selling_price) / d.mrp) * 100);
      if (discount >= 70) add("discount_deep", `${discount}% below MRP.`);
      else if (discount === 0) add("no_discount", "Selling at MRP.");
    }
  }
  if (d.hsn_code && !/^(\d{4}|\d{6}|\d{8})$/.test(d.hsn_code)) add("hsn_invalid", `HSN "${d.hsn_code}".`);
  if (d.gst_rate !== undefined) {
    const rate = d.gst_rate > 0 && d.gst_rate < 1 ? Math.round(d.gst_rate * 10000) / 100 : d.gst_rate; // 0.18 -> 18
    if (!KNOWN_GST_RATES.has(rate)) add("gst_unusual", `GST ${d.gst_rate}%.`);
  }
  if (d.barcode && !isValidGtin(d.barcode)) add("barcode_invalid", `Barcode "${d.barcode}".`);
  if (d.stock !== undefined && d.stock <= 0) add("out_of_stock", "Stock is 0.");
  return issues;
}

export function scoreSku(missing: AttributeKey[], issues: Issue[]) {
  const missingWeight = missing.reduce((s, k) => s + (ATTRIBUTE_BY_KEY.get(k)?.weight ?? 0), 0);
  const completeness = Math.round(((TOTAL_WEIGHT - missingWeight) / TOTAL_WEIGHT) * 100);
  const penalty = issues.reduce((s, i) => s + (i.severity === "critical" ? 25 : i.severity === "warning" ? 8 : 0), 0);
  const quality = Math.max(0, 100 - penalty);
  const readiness = Math.round(completeness * 0.7 + quality * 0.3);
  return { completeness, readiness: issues.some((i) => i.severity === "critical") ? Math.min(readiness, 49) : readiness };
}

// ---------------------------------------------------------------------------
// Whole sheet
// ---------------------------------------------------------------------------

export type CatalogueSummary = {
  skuCount: number;
  /** Rows dropped because they had no SKU and no title. */
  skippedRows: number;
  averageReadiness: number;
  averageCompleteness: number;
  /** SKUs with readiness of 80+ and no critical problems. */
  readyToList: number;
  needsWork: number;
  /** SKUs below 50 or with a critical problem. */
  critical: number;
  coverage: { key: AttributeKey; label: string; importance: AttributeDef["importance"]; present: number; percent: number; inSheet: boolean }[];
  issues: { code: IssueCode; title: string; fix: string; severity: Severity; count: number }[];
  categories: { name: string; count: number }[];
  pricing: {
    priced: number;
    minPrice: number | null;
    medianPrice: number | null;
    maxPrice: number | null;
    averageDiscount: number | null;
    bands: { label: string; count: number }[];
  };
  columns: { mapped: { key: AttributeKey; column: string }[]; bulletColumns: number; imageColumns: number; unmapped: string[] };
};

export type SheetAnalysis = { items: SkuAnalysis[]; summary: CatalogueSummary };

const PRICE_BANDS = [
  { label: "Under ₹500", max: 500 },
  { label: "₹500–999", max: 1000 },
  { label: "₹1,000–2,499", max: 2500 },
  { label: "₹2,500–4,999", max: 5000 },
  { label: "₹5,000+", max: Infinity },
];

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 100) / 100;
};

/**
 * Runs every rule-based check on a sheet. `records` are the sheet rows keyed
 * by header, as PapaParse or the Excel reader return them.
 */
export function analyzeSheet(records: Record<string, unknown>[], headers?: string[]): SheetAnalysis {
  const cols = (headers ?? (records.length ? Object.keys(records[0]) : [])).filter((h) => h !== LINE_KEY);
  const mapping = mapColumns(cols);

  const items: SkuAnalysis[] = [];
  let skippedRows = 0;
  records.forEach((raw, i) => {
    const details = extractDetails(raw, mapping);
    if (!details.sku && !details.name) {
      skippedRows += 1;
      return;
    }
    const missing = SCORED_ATTRIBUTES.filter((a) => !has(details[a.key as keyof ProductDetails])).map((a) => a.key);
    if (!details.sku) missing.unshift("sku");
    const line = typeof raw[LINE_KEY] === "number" && Number.isInteger(raw[LINE_KEY]) && (raw[LINE_KEY] as number) >= 2 ? (raw[LINE_KEY] as number) : i + 2;
    items.push({ line, details, missing, issues: checkSku(details), completeness: 0, readiness: 0 });
  });

  // Cross-SKU checks.
  const skuSeen = new Map<string, number>();
  const titleSeen = new Map<string, number>();
  for (const item of items) {
    if (item.details.sku) {
      const key = normalizeSku(item.details.sku);
      const first = skuSeen.get(key);
      if (first !== undefined) item.issues.unshift({ code: "duplicate_sku", severity: "critical", message: `Same SKU as line ${first}.` });
      else skuSeen.set(key, item.line);
    }
    if (item.details.name) {
      const key = item.details.name.toLowerCase().replace(/\s+/g, " ");
      const first = titleSeen.get(key);
      if (first !== undefined) item.issues.push({ code: "duplicate_title", severity: "warning", message: `Same title as line ${first}.` });
      else titleSeen.set(key, item.line);
    }
  }
  for (const item of items) Object.assign(item, scoreSku(item.missing, item.issues));

  return { items, summary: summarize(items, mapping, skippedRows) };
}

function summarize(items: SkuAnalysis[], mapping: ColumnMapping, skippedRows: number): CatalogueSummary {
  const n = items.length || 1;
  const avg = (f: (i: SkuAnalysis) => number) => Math.round(items.reduce((s, i) => s + f(i), 0) / n);
  const hasCritical = (i: SkuAnalysis) => i.issues.some((x) => x.severity === "critical");

  const inSheet = (k: AttributeKey) =>
    Boolean(mapping.fields[k]) ||
    (k === "bullets" && mapping.bulletColumns.length > 0) ||
    (k === "images" && mapping.imageColumns.length > 0) ||
    (k === "dimensions" && mapping.unmapped.some((c) => /^(length|width|breadth|height|depth)/.test(squash(c))));

  const coverage = SCORED_ATTRIBUTES.map((a) => {
    const present = items.filter((i) => !i.missing.includes(a.key)).length;
    return { key: a.key, label: a.label, importance: a.importance, present, percent: Math.round((present / n) * 100), inSheet: inSheet(a.key) };
  });

  const issueCounts = new Map<IssueCode, number>();
  for (const i of items) for (const code of new Set(i.issues.map((x) => x.code))) issueCounts.set(code, (issueCounts.get(code) ?? 0) + 1);
  const severityRank: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
  const issues = [...issueCounts.entries()]
    .map(([code, count]) => ({ code, count, ...ISSUE_INFO[code] }))
    .sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || b.count - a.count);

  const catCounts = new Map<string, number>();
  for (const i of items) {
    const c = i.details.category?.trim() || "Uncategorised";
    catCounts.set(c, (catCounts.get(c) ?? 0) + 1);
  }
  const categories = [...catCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 30);

  const prices = items.map((i) => i.details.selling_price).filter((p): p is number => p !== undefined && p > 0);
  const discounts = items
    .filter((i) => i.details.mrp && i.details.selling_price && i.details.selling_price <= i.details.mrp)
    .map((i) => ((i.details.mrp! - i.details.selling_price!) / i.details.mrp!) * 100);
  const bands = PRICE_BANDS.map((b, idx) => ({
    label: b.label,
    count: prices.filter((p) => p < b.max && p >= (idx ? PRICE_BANDS[idx - 1].max : 0)).length,
  }));

  return {
    skuCount: items.length,
    skippedRows,
    averageReadiness: avg((i) => i.readiness),
    averageCompleteness: avg((i) => i.completeness),
    readyToList: items.filter((i) => i.readiness >= 80 && !hasCritical(i)).length,
    needsWork: items.filter((i) => i.readiness >= 50 && i.readiness < 80 && !hasCritical(i)).length,
    critical: items.filter((i) => i.readiness < 50 || hasCritical(i)).length,
    coverage,
    issues,
    categories,
    pricing: {
      priced: prices.length,
      minPrice: prices.length ? Math.min(...prices) : null,
      medianPrice: median(prices),
      maxPrice: prices.length ? Math.max(...prices) : null,
      averageDiscount: discounts.length ? Math.round(discounts.reduce((s, d) => s + d, 0) / discounts.length) : null,
      bands,
    },
    columns: {
      mapped: (Object.entries(mapping.fields) as [AttributeKey, string][]).map(([key, column]) => ({ key, column })),
      bulletColumns: mapping.bulletColumns.length,
      imageColumns: mapping.imageColumns.length,
      unmapped: mapping.unmapped.slice(0, 40),
    },
  };
}

/** What the AI step sees for one SKU. Also the input to the reuse hash. */
export function aiInputFor(d: Omit<ProductDetails, "unparsed">) {
  const clip = (s: string | undefined, max: number) => (s && s.length > max ? `${s.slice(0, max)}…` : s);
  return {
    sku: d.sku,
    title: d.name,
    category: d.category,
    brand: d.brand,
    mrp: d.mrp,
    selling_price: d.selling_price,
    description: clip(d.description, 600),
    bullets: (d.bullets ?? []).slice(0, 5).map((b) => clip(b, 200)),
    image_count: (d.images ?? []).length,
    colour: d.colour,
    size: d.size,
    material: clip(d.material, 120),
    net_quantity: d.net_quantity,
    weight: d.weight,
    extra: Object.fromEntries(Object.entries(d.extra ?? {}).slice(0, 8)),
  };
}

// ---------------------------------------------------------------------------
// Sheet grid -> records
// ---------------------------------------------------------------------------

/**
 * Turns a raw grid (array of rows) into header + records. Marketplace
 * templates often have title or instruction rows above the real header, so
 * the header is the first of the top 10 rows that has SKU and title columns.
 */
export function gridToRecords(grid: unknown[][]) {
  const cellText = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
  let headerIndex = grid.findIndex((row, i) => i < 10 && missingRequiredColumns(mapColumns(row.map(cellText))).length === 0);
  if (headerIndex === -1) headerIndex = grid.findIndex((row) => row.some((c) => cellText(c) !== ""));
  if (headerIndex === -1) return { headers: [] as string[], records: [] as Record<string, unknown>[], headerLine: 0 };

  // Blank or repeated headers get a unique name so no column is lost.
  const seen = new Map<string, number>();
  const headers = grid[headerIndex].map((c, i) => {
    const base = cellText(c).slice(0, 180) || `Column ${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n > 1 ? `${base} (${n})` : base;
  });

  const records: Record<string, unknown>[] = [];
  grid.slice(headerIndex + 1).forEach((row, offset) => {
    if (!row.some((c) => cellText(c) !== "")) return;
    // The sheet's own row number, so results point at the right line.
    const rec: Record<string, unknown> = { [LINE_KEY]: headerIndex + offset + 2 };
    headers.forEach((h, i) => {
      const v = row[i];
      if (v === null || v === undefined || v === "") return;
      rec[h] = typeof v === "number" || typeof v === "boolean" ? v : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, MAX_TEXT);
    });
    records.push(rec);
  });
  return { headers, records, headerLine: headerIndex + 1 };
}
