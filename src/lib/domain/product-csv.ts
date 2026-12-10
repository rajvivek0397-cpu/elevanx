import { productRowSchema, type ProductRow } from "@/lib/validation/product";
import { normalizeSku } from "./format";

/** Column names we accept for each field (compared lower-case, spaces/underscores ignored). */
const HEADER_ALIASES: Record<keyof ProductRow, string[]> = {
  sku: ["sku", "skuid", "skucode", "sellersku", "itemcode", "productcode", "styleid"],
  name: ["name", "productname", "title", "producttitle", "itemname"],
  category: ["category", "productcategory", "subcategory", "producttype"],
  mrp: ["mrp", "maximumretailprice", "listprice"],
  selling_price: ["sellingprice", "sp", "price", "saleprice", "offerprice"],
};

export const CSV_TEMPLATE_HEADERS = ["sku", "name", "category", "mrp", "selling_price"] as const;

const squash = (h: string) => h.toLowerCase().replace(/[\s_\-().]/g, "");

/** Maps the file's headers to our fields. Returns which required fields are missing. */
export function mapHeaders(headers: string[]) {
  const mapping: Partial<Record<keyof ProductRow, string>> = {};
  for (const header of headers) {
    const key = squash(header);
    for (const [field, aliases] of Object.entries(HEADER_ALIASES) as [keyof ProductRow, string[]][]) {
      if (!mapping[field] && aliases.includes(key)) mapping[field] = header;
    }
  }
  const required: (keyof ProductRow)[] = ["sku", "name", "mrp", "selling_price"];
  const missing = required.filter((f) => !mapping[f]);
  return { mapping, missing };
}

/** "₹1,299.00", "Rs. 1299", "INR 1299" -> "1299.00". Leaves other text for Zod to reject. */
export function cleanPrice(value: unknown) {
  if (typeof value !== "string") return value;
  return value.replace(/^\s*(₹|rs\.?|inr)\s*/i, "").replace(/,/g, "").trim();
}

export type RowStatus = "valid" | "invalid" | "duplicate_in_file" | "duplicate_existing";

export type AnalyzedRow = {
  /** 1-based line number in the file, counting the header as line 1. */
  line: number;
  status: RowStatus;
  sku: string;
  name: string;
  errors: string[];
  product?: ProductRow;
};

export type ImportAnalysis = {
  rows: AnalyzedRow[];
  valid: ProductRow[];
  counts: Record<RowStatus, number> & { total: number };
};

/** Picks our fields out of a raw CSV record using the header mapping. */
export function pickFields(raw: Record<string, unknown>, mapping: Partial<Record<keyof ProductRow, string>>) {
  const get = (f: keyof ProductRow) => {
    const col = mapping[f];
    const v = col ? raw[col] : undefined;
    return typeof v === "string" ? v.trim() : v;
  };
  return {
    sku: get("sku"),
    name: get("name"),
    category: get("category"),
    mrp: cleanPrice(get("mrp")),
    selling_price: cleanPrice(get("selling_price")),
  };
}

/**
 * Validates every row and flags duplicate SKUs, both inside the file and
 * against SKUs the brand already has. Pure, so it runs the same in the
 * browser preview and on the server before anything is written.
 */
export function analyzeProductRows(
  records: Record<string, unknown>[],
  existingSkus: Iterable<string> = [],
): ImportAnalysis {
  const headers = records.length ? Object.keys(records[0]) : [];
  const { mapping } = mapHeaders(headers);
  const existing = new Set(Array.from(existingSkus, normalizeSku));
  const seen = new Map<string, number>();

  const rows: AnalyzedRow[] = records.map((raw, i) => {
    const line = i + 2;
    const fields = pickFields(raw, mapping);
    const parsed = productRowSchema.safeParse(fields);
    const sku = typeof fields.sku === "string" ? fields.sku : "";
    const name = typeof fields.name === "string" ? fields.name : "";

    if (!parsed.success) {
      return {
        line,
        status: "invalid",
        sku,
        name,
        errors: parsed.error.issues.map((iss) => `${String(iss.path[0] ?? "row")}: ${iss.message}`),
      };
    }

    const key = normalizeSku(parsed.data.sku);
    const firstLine = seen.get(key);
    if (firstLine !== undefined) {
      return { line, status: "duplicate_in_file", sku, name, errors: [`Same SKU as line ${firstLine}`] };
    }
    seen.set(key, line);

    if (existing.has(key)) {
      return { line, status: "duplicate_existing", sku, name, errors: ["SKU already exists for this brand"] };
    }
    return { line, status: "valid", sku, name, errors: [], product: parsed.data };
  });

  const counts = { total: rows.length, valid: 0, invalid: 0, duplicate_in_file: 0, duplicate_existing: 0 };
  for (const r of rows) counts[r.status] += 1;

  return { rows, valid: rows.flatMap((r) => (r.product ? [r.product] : [])), counts };
}
