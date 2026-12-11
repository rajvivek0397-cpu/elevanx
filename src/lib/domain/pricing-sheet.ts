// Reads a pricing sheet (CSV or Excel, already turned into a grid of cells):
// per-SKU costs, competitor prices, or both in the same file. Plain code,
// pure, so the browser can preview it and the server can trust nothing.

import { normalizeSku } from "./format";
import { parseNumber } from "./product-intelligence";
import { COMPETITOR_MARKETPLACES, type CompetitorMarketplace } from "./pricing";

const squash = (h: string) => h.toLowerCase().replace(/[\s_\-().:/#%₹]/g, "");

const COLUMNS = {
  sku: ["sku", "skuid", "skucode", "sellersku", "itemcode", "productcode", "yoursku", "oursku", "mysku", "itemsku"],
  unit_cost: ["unitcost", "cost", "costprice", "cogs", "productcost", "landedcost", "purchaseprice", "buyingprice", "costperunit", "unitcostexgst", "costexgst"],
  packaging_cost: ["packagingcost", "packaging", "packingcost", "packcost"],
  other_cost: ["othercost", "othercosts", "adcost", "marketingcost", "adspend", "extracost"],
  marketplace: ["marketplace", "channel", "platform", "site", "store"],
  competitor: ["competitor", "competitorname", "competitorbrand", "competitorseller", "rival", "rivalbrand"],
  product: ["competitorproduct", "competitortitle", "competitorlisting", "product", "producttitle", "title", "listing"],
  price: ["competitorprice", "rivalprice", "price", "sellingprice", "offerprice", "marketprice"],
  url: ["url", "link", "competitorurl", "competitorlink", "productlink", "producturl"],
  observed_on: ["date", "checkedon", "observedon", "capturedon", "pricedate", "seenon", "checkeddate"],
} as const;

type Column = keyof typeof COLUMNS;

export type SheetCost = { sku: string; unit_cost: number; packaging_cost: number; other_cost: number };
export type SheetCompetitor = {
  sku: string;
  marketplace: CompetitorMarketplace;
  competitor: string;
  product: string | null;
  price: number;
  url: string | null;
  observed_on: string | null;
};
export type PricingSheet = {
  costs: SheetCost[];
  competitors: SheetCompetitor[];
  /** Line-level problems, e.g. "Line 4: price is not a number". */
  problems: string[];
  /** Which kinds of data the headers contain. */
  found: { costs: boolean; competitors: boolean };
};

export const MAX_PRICING_SHEET_ROWS = 5000;

function mapHeaders(headers: string[]) {
  const map: Partial<Record<Column, number>> = {};
  headers.forEach((h, i) => {
    const key = squash(h);
    for (const col of Object.keys(COLUMNS) as Column[]) {
      if (map[col] === undefined && (COLUMNS[col] as readonly string[]).includes(key)) {
        map[col] = i;
        return;
      }
    }
  });
  return map;
}

export function marketplaceFrom(value: string): CompetitorMarketplace {
  const v = value.toLowerCase();
  if (/amazon|amzn/.test(v)) return "amazon";
  if (/flipkart|fk\b/.test(v)) return "flipkart";
  if (/web|site|d2c|shopify|own/.test(v)) return "website";
  return COMPETITOR_MARKETPLACES.includes(v as CompetitorMarketplace) ? (v as CompetitorMarketplace) : "other";
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const ymd = (y: string, m: number | string, d: string) => {
  const year = y.length === 2 ? `20${y}` : y;
  const month = Number(m);
  const day = Number(d);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  // Reject days that don't exist (31 April, 30 February): the database would refuse them.
  const check = new Date(Date.UTC(Number(year), month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
};

/**
 * Dates as YYYY-MM-DD from "2026-12-01", "01/12/2026" or "01-12-26" (Indian day-first), "01-Dec-2026",
 * "Dec 01, 2026", any of those followed by a time, and Excel dates (also when saved to CSV as a number like 46357).
 */
export function dateFrom(value: unknown): string | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  if (typeof value === "number" && value > 30000 && value < 80000) {
    // Excel serial day number (days since 1899-12-30).
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000).toISOString().slice(0, 10);
  }
  const s = String(value ?? "").trim().toLowerCase();
  if (/^\d{5}(\.\d+)?$/.test(s)) return dateFrom(Number(s));
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?![\d])/);
  if (m) return ymd(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?![\d])/);
  if (m) return ymd(m[3], m[2], m[1]);
  m = s.match(/^(\d{1,2})[\s-]([a-z]{3})[a-z]*\.?[\s,-]+(\d{4}|\d{2})(?![\d])/);
  if (m && MONTHS.includes(m[2])) return ymd(m[3], MONTHS.indexOf(m[2]) + 1, m[1]);
  m = s.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})(?![\d])/);
  if (m && MONTHS.includes(m[1])) return ymd(m[3], MONTHS.indexOf(m[1]) + 1, m[2]);
  return null;
}

const cellText = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

export function readPricingSheet(grid: unknown[][]): PricingSheet {
  const problems: string[] = [];
  const headerIndex = grid.findIndex((row, i) => i < 10 && mapHeaders(row.map(cellText)).sku !== undefined);
  if (headerIndex === -1) {
    return { costs: [], competitors: [], problems: ['Couldn\'t find a "SKU" column in the first 10 rows.'], found: { costs: false, competitors: false } };
  }
  const cols = mapHeaders(grid[headerIndex].map(cellText));
  const found = { costs: cols.unit_cost !== undefined, competitors: cols.price !== undefined && cols.competitor !== undefined };
  if (!found.costs && !found.competitors) {
    problems.push('No cost or competitor price columns found. Use "Unit cost" for costs, or "Competitor" and "Price" for competitor prices.');
  }

  const costs = new Map<string, SheetCost>();
  const competitors: SheetCompetitor[] = [];
  const get = (row: unknown[], c: Column) => (cols[c] === undefined ? "" : cellText(row[cols[c]!]));
  const money = (row: unknown[], c: Column) => (cols[c] === undefined ? undefined : parseNumber(row[cols[c]!]));

  grid.slice(headerIndex + 1).forEach((row, offset) => {
    if (!row.some((c) => cellText(c) !== "")) return;
    const line = headerIndex + offset + 2;
    const sku = normalizeSku(get(row, "sku"));
    if (!sku) return problems.push(`Line ${line}: no SKU.`);
    if (sku.length > 64) return problems.push(`Line ${line}: SKU is longer than 64 characters.`);

    if (found.costs && get(row, "unit_cost") !== "") {
      const unit = money(row, "unit_cost");
      const pack = get(row, "packaging_cost") === "" ? 0 : money(row, "packaging_cost");
      const other = get(row, "other_cost") === "" ? 0 : money(row, "other_cost");
      if (unit === undefined || unit < 0 || pack === undefined || pack < 0 || other === undefined || other < 0) {
        problems.push(`Line ${line}: costs must be numbers of 0 or more.`);
      } else {
        costs.set(sku, { sku, unit_cost: unit, packaging_cost: pack, other_cost: other });
      }
    }

    if (found.competitors && (get(row, "competitor") !== "" || get(row, "price") !== "")) {
      const price = money(row, "price");
      const competitor = get(row, "competitor").slice(0, 120);
      if (!competitor) return problems.push(`Line ${line}: competitor name missing.`);
      if (price === undefined || price <= 0) return problems.push(`Line ${line}: competitor price must be a number above 0.`);
      const url = get(row, "url");
      competitors.push({
        sku,
        marketplace: marketplaceFrom(get(row, "marketplace")),
        competitor,
        product: get(row, "product").slice(0, 300) || null,
        price: Math.round(price * 100) / 100,
        url: /^https?:\/\/\S+$/i.test(url) && url.length <= 1000 ? url : null,
        observed_on: cols.observed_on === undefined ? null : dateFrom(row[cols.observed_on]),
      });
    }
  });

  return { costs: [...costs.values()], competitors, problems, found };
}
