// Reads Amazon and Flipkart seller reports (CSV, tab-separated .txt or Excel,
// already turned into a grid of cells):
// - listings: Amazon "All Listings" / "Active Listings" / suppressed listings
//   reports, Flipkart listing exports. One row per listing with its status.
// - sales: Amazon business report ("Detail Page Sales and Traffic by Child
//   Item"), Flipkart sales or orders reports. Added up per SKU.
// Plain code, pure, so the browser can preview a file and the server
// re-checks everything.

import { normalizeSku } from "./format";
import { parseNumber } from "./product-intelligence";
import { dateFrom } from "./pricing-sheet";

export const MARKETPLACES = ["amazon", "flipkart"] as const;
export type Marketplace = (typeof MARKETPLACES)[number];
export const MARKETPLACE_LABELS: Record<Marketplace, string> = { amazon: "Amazon", flipkart: "Flipkart" };

export const REPORT_KINDS = ["listings", "sales", "returns"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_KIND_LABELS: Record<ReportKind, string> = { listings: "Listings report", sales: "Sales / orders / business report", returns: "Returns / RTO report" };

export const LISTING_STATUSES = ["active", "out_of_stock", "suppressed", "inactive", "blocked", "incomplete"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];
export const LISTING_STATUS_LABELS: Record<ListingStatus, string> = {
  active: "Active",
  out_of_stock: "Out of stock",
  suppressed: "Suppressed",
  inactive: "Inactive",
  blocked: "Blocked",
  incomplete: "Incomplete",
};
/** Statuses where a shopper can't buy the listing at all. */
export const NOT_BUYABLE: readonly ListingStatus[] = ["suppressed", "inactive", "blocked", "incomplete"];

export const MAX_LISTING_LINES = 10000;
export const MAX_SALES_REPORT_LINES = 10000;
/** Order-level files are added up per SKU in the browser, so the raw file can be bigger. */
export const MAX_SALES_PERIOD_DAYS = 366;
/** Day-by-day lines (one per SKU per day) kept from a dated sales file. Bigger files are added up by week. */
export const MAX_DAILY_LINES = 60000;

export const squash = (h: string) => h.replace(/^\uFEFF/, "").toLowerCase().replace(/[\s_\-().:/#%₹?]/g, "");
export const cellText = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

const SKU = ["sku", "sellersku", "merchantsku", "msku", "skuid", "sellerskuid", "skucode", "itemsku", "yoursku"];
const LISTING_ID = ["asin", "asin1", "childasin", "fsn", "flipkartserialnumber", "productid", "listingid", "itemid"];
const TITLE = ["itemname", "title", "producttitle", "productname", "name", "product"];

const LISTING_COLUMNS = {
  sku: SKU,
  listing_id: LISTING_ID,
  title: TITLE,
  price: ["price", "yoursellingprice", "sellingprice", "yourprice", "listingprice", "sp", "saleprice", "offerprice"],
  mrp: ["mrp", "maximumretailprice", "listprice", "maximumretailpriceinr"],
  quantity: ["quantity", "qty", "yourstockcount", "stockcount", "systemstockcount", "stock", "availablequantity", "available", "inventory", "afnfulfillablequantity"],
  status: ["status", "listingstatus", "itemstatus", "productstatus", "state"],
  status_detail: ["reason", "inactivereason", "statuschangereason", "issue", "issues", "issuedescription", "suppressionreason", "alerttype", "statusreason", "errormessage"],
} as const;

const SALES_COLUMNS = {
  sku: SKU,
  listing_id: ["childasin", "asin", "fsn", "flipkartserialnumber", "productid"],
  title: TITLE,
  date: ["date", "orderdate", "orderedon", "orderdatetime", "shipmentdate", "invoicedate", "dispatchdate", "saledate", "purchasedate"],
  units: ["unitsordered", "units", "quantity", "qty", "itemquantity", "quantitysold", "unitssold", "netunits", "grossunits", "orderedunits"],
  revenue: [
    "orderedproductsales",
    "sales",
    "totalsales",
    "netsales",
    "grosssales",
    "gmv",
    "salesamount",
    "invoiceamount",
    "finalinvoiceamount",
    "totalamount",
    "revenue",
    "ordervalue",
    "itemtotal",
  ],
  unit_price: ["sellingpriceperitem", "sellingprice", "priceperunit", "itemprice", "unitprice", "finalsellingprice", "price"],
  sessions: ["sessionstotal", "sessions", "views", "productviews", "listingviews", "pageviewsviews"],
  page_views: ["pageviewstotal", "pageviews"],
  buy_box: ["featuredofferbuyboxpercentage", "buyboxpercentage", "featuredofferpercentage", "buybox"],
  status: ["orderstatus", "orderitemstatus", "orderstate", "itemstatus", "status", "eventsubtype", "eventtype"],
} as const;

type ListingColumn = keyof typeof LISTING_COLUMNS;
type SalesColumn = keyof typeof SALES_COLUMNS;

export function mapHeaders<C extends string>(headers: string[], columns: Record<C, readonly string[]>) {
  const map: Partial<Record<C, number>> = {};
  // Exact names first (so "Units Ordered" wins over a looser alias), in the order the aliases are listed.
  const keys = headers.map(squash);
  for (const col of Object.keys(columns) as C[]) {
    for (const alias of columns[col]) {
      const i = keys.findIndex((k, idx) => k === alias && !Object.values(map).includes(idx));
      if (i !== -1) {
        map[col] = i;
        break;
      }
    }
  }
  return map;
}

export function findHeader<C extends string>(grid: unknown[][], columns: Record<C, readonly string[]>, need: (map: Partial<Record<C, number>>) => boolean) {
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    const map = mapHeaders(grid[i].map(cellText), columns);
    if (need(map)) return { index: i, map };
  }
  return null;
}

const money = (v: unknown): number | null | undefined => {
  if (cellText(v) === "") return null;
  const n = parseNumber(v);
  if (n === undefined || n < 0 || n >= 1e10) return undefined;
  return Math.round(n * 100) / 100;
};

/** Guesses the marketplace and kind of report from its headers and file name. */
export function guessReport(grid: unknown[][], fileName = ""): { marketplace: Marketplace; kind: ReportKind } {
  const headers = grid.slice(0, 10).flat().map((c) => squash(cellText(c)));
  const has = (list: readonly string[]) => headers.some((h) => list.includes(h));
  const name = fileName.toLowerCase();
  const flipkart = has(["fsn", "flipkartserialnumber", "yoursellingprice", "listingstatus", "inactivereason", "orderitemid", "fulfilmenttype"]) || /flipkart|fk[_\-\s.]|fbf/.test(name);
  const amazon = !flipkart && (has(["asin", "asin1", "childasin", "parentasin", "sellersku", "featuredofferbuyboxpercentage", "orderedproductsales"]) || /amazon|amzn|asin|fba/.test(name));
  // Returns reports: Amazon customer returns (FBA or seller-fulfilled), Flipkart returns / RTO.
  const returns =
    has(["returntype", "returnreason", "returnid", "returnrequestdate", "returnrequeststatus", "detaileddisposition", "returnquantity", "returnstatus", "returndate", "returnsubreason", "amazonrmaid"]) ||
    (/return|\brto\b/.test(name) && !/order|sales|business/.test(name));
  if (returns) return { marketplace: amazon ? "amazon" : flipkart ? "flipkart" : "amazon", kind: "returns" };
  const sales =
    has(["unitsordered", "orderedproductsales", "sessionstotal", "featuredofferbuyboxpercentage", "orderdate", "orderedon", "orderitemid", "gmv", "invoiceamount"]) ||
    (/sales|business|order/.test(name) && !/listing/.test(name));
  return { marketplace: amazon ? "amazon" : flipkart ? "flipkart" : "amazon", kind: sales ? "sales" : "listings" };
}

/** Turns a marketplace's own status words into one of our statuses. */
export function normaliseListingStatus(raw: string, quantity: number | null): ListingStatus {
  const s = raw.toLowerCase();
  if (/suppress|search.?suppressed|detail page removed|stranded/.test(s)) return "suppressed";
  if (/block|reject|delist|banned|archiv|qc.?fail/.test(s)) return "blocked";
  if (/out.?of.?stock|\boos\b|sold.?out|no.?inventory|no.?stock/.test(s)) return "out_of_stock";
  if (/incomplete|ready.?for.?activation|draft|pending|in.?progress|missing/.test(s)) return "incomplete";
  if (/inactive|paused|closed|disabled|not.?live|unlisted/.test(s)) return "inactive";
  if (s === "" || /active|live|listed|enabled|buyable/.test(s)) return quantity === 0 ? "out_of_stock" : "active";
  return "inactive";
}

// ---------------------------------------------------------------------------
// Listings
// ---------------------------------------------------------------------------

export type SheetListing = {
  sku: string;
  listing_id: string | null;
  title: string | null;
  price: number | null;
  mrp: number | null;
  quantity: number | null;
  status: ListingStatus;
  status_detail: string | null;
};

export type ListingsSheet = {
  lines: SheetListing[];
  problems: string[];
  found: { prices: boolean; mrp: boolean; quantity: boolean; status: boolean };
};

export function readListingsSheet(grid: unknown[][]): ListingsSheet {
  const found = { prices: false, mrp: false, quantity: false, status: false };
  const header = findHeader(grid, LISTING_COLUMNS, (m) => m.sku !== undefined || m.listing_id !== undefined);
  if (!header) return { lines: [], problems: ['Couldn\'t find a "SKU" or "ASIN"/"FSN" column in the first 10 rows.'], found };
  const cols = header.map;
  found.prices = cols.price !== undefined;
  found.mrp = cols.mrp !== undefined;
  found.quantity = cols.quantity !== undefined;
  found.status = cols.status !== undefined;
  const problems: string[] = [];
  const text = (row: unknown[], c: ListingColumn) => (cols[c] === undefined ? "" : cellText(row[cols[c]!]));
  const merged = new Map<string, SheetListing>();

  grid.slice(header.index + 1).forEach((row, offset) => {
    if (!row.some((c) => cellText(c) !== "")) return;
    const line = header.index + offset + 2;
    const listingId = text(row, "listing_id").slice(0, 40).toUpperCase() || null;
    const sku = normalizeSku(text(row, "sku") || listingId || "");
    if (!sku) return problems.push(`Line ${line}: no SKU or ASIN/FSN.`);
    if (sku.length > 64) return problems.push(`Line ${line}: SKU is longer than 64 characters.`);
    const price = cols.price === undefined ? null : money(row[cols.price]);
    if (price === undefined) return problems.push(`Line ${line}: price is not a number.`);
    const mrp = cols.mrp === undefined ? null : money(row[cols.mrp]);
    if (mrp === undefined) return problems.push(`Line ${line}: MRP is not a number.`);
    let quantity: number | null = null;
    if (text(row, "quantity") !== "") {
      const q = parseNumber(row[cols.quantity!]);
      if (q === undefined || q < 0 || !Number.isInteger(q) || q > 10_000_000) return problems.push(`Line ${line}: quantity must be a whole number of 0 or more.`);
      quantity = q;
    }
    const rawStatus = text(row, "status");
    const detail = text(row, "status_detail");
    // A reason column on its own ("Missing main image") also says the listing isn't live.
    const status = normaliseListingStatus(rawStatus || (detail ? "suppressed" : ""), quantity);
    const statusDetail = [rawStatus, detail].filter(Boolean).join(": ").slice(0, 300) || null;
    const prev = merged.get(sku);
    if (prev) {
      // The same SKU twice (e.g. one row per suppression issue): keep the worst status, join the reasons.
      if (statusRank(status) > statusRank(prev.status)) prev.status = status;
      if (detail && !prev.status_detail?.includes(detail)) prev.status_detail = [prev.status_detail, detail].filter(Boolean).join("; ").slice(0, 300);
      return;
    }
    merged.set(sku, { sku, listing_id: listingId, title: text(row, "title").slice(0, 300) || null, price, mrp, quantity, status, status_detail: statusDetail });
  });
  return { lines: [...merged.values()], problems, found };
}

const statusRank = (s: ListingStatus) => ["active", "out_of_stock", "incomplete", "inactive", "suppressed", "blocked"].indexOf(s);

// ---------------------------------------------------------------------------
// Sales
// ---------------------------------------------------------------------------

export type SheetSalesTotal = {
  sku: string;
  listing_id: string | null;
  title: string | null;
  units: number;
  revenue: number | null;
  sessions: number | null;
  page_views: number | null;
  buy_box_pct: number | null;
};

/** One SKU on one day, from an order-level file. Units and sales leave out cancelled and returned orders. */
export type SheetDailySales = {
  sku: string;
  day: string;
  units: number;
  revenue: number | null;
  cancelled_units: number;
  returned_units: number;
};

export type SalesReportSheet = {
  lines: SheetSalesTotal[];
  /** Per SKU per day, when the file has order dates (empty otherwise). */
  daily: SheetDailySales[];
  /** true when there were too many day lines and they were added up by week (day = the Monday). */
  dailyByWeek: boolean;
  /** First and last order date, when the file has dates (a business report has none). */
  periodStart: string | null;
  periodEnd: string | null;
  skipped: { cancelled: number; returned: number };
  problems: string[];
  found: { revenue: boolean; sessions: boolean; buyBox: boolean; dates: boolean };
};

const mondayOf = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
};

function foldDaily(rows: SheetDailySales[], key: (d: SheetDailySales) => string) {
  const out = new Map<string, SheetDailySales>();
  for (const r of rows) {
    const day = key(r);
    const k = `${r.sku}|${day}`;
    const prev = out.get(k);
    if (!prev) {
      out.set(k, { ...r, day });
      continue;
    }
    prev.units += r.units;
    prev.cancelled_units += r.cancelled_units;
    prev.returned_units += r.returned_units;
    if (r.revenue !== null) prev.revenue = Math.round(((prev.revenue ?? 0) + r.revenue) * 100) / 100;
  }
  return [...out.values()];
}

export function readSalesReportSheet(grid: unknown[][]): SalesReportSheet {
  const empty = { lines: [], daily: [], dailyByWeek: false, periodStart: null, periodEnd: null, skipped: { cancelled: 0, returned: 0 }, found: { revenue: false, sessions: false, buyBox: false, dates: false } };
  const header = findHeader(grid, SALES_COLUMNS, (m) => (m.sku !== undefined || m.listing_id !== undefined) && m.units !== undefined);
  if (!header) return { ...empty, problems: ['Couldn\'t find a "SKU" (or ASIN/FSN) column and a "Units" or "Quantity" column in the first 10 rows.'] };
  const cols = header.map;
  const found = { revenue: cols.revenue !== undefined || cols.unit_price !== undefined, sessions: cols.sessions !== undefined, buyBox: cols.buy_box !== undefined, dates: cols.date !== undefined };
  const problems: string[] = [];
  const text = (row: unknown[], c: SalesColumn) => (cols[c] === undefined ? "" : cellText(row[cols[c]!]));
  const totals = new Map<string, SheetSalesTotal & { bbWeight: number; bbSum: number }>();
  const dates: string[] = [];
  const daily: SheetDailySales[] = [];
  let cancelled = 0;
  let returned = 0;

  grid.slice(header.index + 1).forEach((row, offset) => {
    if (!row.some((c) => cellText(c) !== "")) return;
    const line = header.index + offset + 2;
    const listingId = text(row, "listing_id").slice(0, 40).toUpperCase() || null;
    const sku = normalizeSku(text(row, "sku") || listingId || "");
    if (!sku) return problems.push(`Line ${line}: no SKU or ASIN/FSN.`);
    if (sku.length > 64) return problems.push(`Line ${line}: SKU is longer than 64 characters.`);
    const day = cols.date === undefined ? null : (dateFrom(row[cols.date]) ?? dateFrom(text(row, "date").slice(0, 10)));
    const status = text(row, "status");
    if (/cancel|return|rto|refund/i.test(status)) {
      const isCancel = /cancel/i.test(status);
      if (isCancel) cancelled += 1;
      else returned += 1;
      if (day) {
        const q = parseNumber(row[cols.units!]);
        const n = q !== undefined && Number.isInteger(q) && q > 0 && q <= 10_000_000 ? q : 1;
        daily.push({ sku, day, units: 0, revenue: null, cancelled_units: isCancel ? n : 0, returned_units: isCancel ? 0 : n });
      }
      return;
    }
    const units = parseNumber(row[cols.units!]);
    if (units === undefined || units < 0 || !Number.isInteger(units) || units > 10_000_000) return problems.push(`Line ${line}: units must be a whole number of 0 or more.`);
    let revenue: number | null = null;
    if (cols.revenue !== undefined && text(row, "revenue") !== "") {
      const r = money(row[cols.revenue]);
      if (r === undefined) return problems.push(`Line ${line}: sales amount is not a number.`);
      revenue = r;
    } else if (cols.unit_price !== undefined && text(row, "unit_price") !== "") {
      const p = money(row[cols.unit_price]);
      if (p === undefined) return problems.push(`Line ${line}: selling price is not a number.`);
      revenue = p === null ? null : Math.round(p * units * 100) / 100;
    }
    const count = (c: SalesColumn) => {
      if (text(row, c) === "") return null;
      const n = parseNumber(row[cols[c]!]);
      return n === undefined || n < 0 ? null : Math.round(n);
    };
    const sessions = count("sessions");
    const pageViews = count("page_views");
    let buyBox: number | null = null;
    if (text(row, "buy_box") !== "") {
      const b = parseNumber(row[cols.buy_box!]);
      // Some exports write 0.85 for 85%.
      if (b !== undefined && b >= 0) buyBox = b <= 1 && /\./.test(text(row, "buy_box")) && !text(row, "buy_box").includes("%") ? b * 100 : Math.min(b, 100);
    }
    if (day) {
      dates.push(day);
      daily.push({ sku, day, units, revenue, cancelled_units: 0, returned_units: 0 });
    }
    const prev = totals.get(sku);
    if (prev) {
      prev.units += units;
      if (revenue !== null) prev.revenue = Math.round(((prev.revenue ?? 0) + revenue) * 100) / 100;
      if (sessions !== null) prev.sessions = (prev.sessions ?? 0) + sessions;
      if (pageViews !== null) prev.page_views = (prev.page_views ?? 0) + pageViews;
      if (buyBox !== null) {
        const w = sessions ?? 1;
        prev.bbSum += buyBox * w;
        prev.bbWeight += w;
      }
      return;
    }
    totals.set(sku, {
      sku,
      listing_id: listingId,
      title: text(row, "title").slice(0, 300) || null,
      units,
      revenue,
      sessions,
      page_views: pageViews,
      buy_box_pct: null,
      bbSum: buyBox === null ? 0 : buyBox * (sessions ?? 1),
      bbWeight: buyBox === null ? 0 : (sessions ?? 1),
    });
  });

  const lines = [...totals.values()].map(({ bbSum, bbWeight, ...t }) => ({ ...t, buy_box_pct: bbWeight > 0 ? Math.round((bbSum / bbWeight) * 100) / 100 : null }));
  dates.sort();
  let days = foldDaily(daily, (d) => d.day);
  let dailyByWeek = false;
  if (days.length > MAX_DAILY_LINES) {
    days = foldDaily(days, (d) => mondayOf(d.day));
    dailyByWeek = true;
  }
  // Cancelled or returned lines dated outside the sold period still count: widen the period to cover them.
  const allDays = days.map((d) => d.day).sort();
  const periodStart = [dates[0], allDays[0]].filter(Boolean).sort()[0] ?? null;
  const periodEnd = [dates[dates.length - 1], allDays[allDays.length - 1]].filter(Boolean).sort().pop() ?? null;
  return { lines, daily: days.slice(0, MAX_DAILY_LINES), dailyByWeek, periodStart: periodStart ?? null, periodEnd: periodEnd ?? null, skipped: { cancelled, returned }, problems, found };
}

/** Days from start to end, both included. */
export function periodDays(start: string, end: string) {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
}
