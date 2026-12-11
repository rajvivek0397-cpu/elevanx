// Reads inventory files (CSV or Excel, already turned into a grid of cells):
// stock reports (Amazon FBA inventory and inventory-age reports, Flipkart
// stock, your own warehouse sheet) and sales history (one row per order,
// day or week). Plain code, pure, so the browser can preview a file and the
// server re-checks everything.

import { normalizeSku } from "./format";
import { parseNumber } from "./product-intelligence";
import { dateFrom, marketplaceFrom } from "./pricing-sheet";
import { dayNumber, type SalesChannel, type StockSource } from "./inventory";

const squash = (h: string) => h.toLowerCase().replace(/[\s_\-().:/#%₹?]/g, "");

const SKU = ["sku", "sellersku", "merchantsku", "msku", "skuid", "sellerskuid", "skucode", "itemcode", "productcode", "itemsku", "yoursku"];

const STOCK_COLUMNS = {
  sku: SKU,
  name: ["productname", "product", "title", "itemname", "producttitle", "description", "productdescription", "name"],
  location: ["location", "warehouse", "warehouseid", "warehousename", "fulfillmentcenter", "fulfillmentcenterid", "fulfilmentcentre", "fc", "fcid", "bin", "binlocation", "godown"],
  available: [
    "available",
    "availableqty",
    "availablequantity",
    "afnfulfillablequantity",
    "fulfillablequantity",
    "sellable",
    "sellableqty",
    "sellablequantity",
    "onhand",
    "onhandqty",
    "stock",
    "stockqty",
    "closingstock",
    "freestock",
    "liveqty",
    "qtyavailable",
    "qty",
    "quantity",
    "inventory",
  ],
  inbound: [
    "inbound",
    "inboundqty",
    "inboundquantity",
    "intransit",
    "intransitqty",
    "afninboundworkingquantity",
    "afninboundshippedquantity",
    "afninboundreceivingquantity",
    "inboundworking",
    "inboundshipped",
    "inboundreceived",
    "inboundreceiving",
    "incoming",
    "onorder",
    "openpo",
    "poqty",
  ],
  reserved: ["reserved", "reservedqty", "reservedquantity", "afnreservedquantity", "committed", "blocked"],
  unsellable: ["unsellable", "afnunsellablequantity", "unfulfillable", "unfulfillablequantity", "damaged", "damagedqty", "defective", "nonsellable", "qcfail"],
  age_0_90: ["invage0to90days", "age0to90", "age0to90days", "0to90days", "090days"],
  age_91_180: ["invage91to180days", "age91to180", "age91to180days", "91to180days", "91180days"],
  age_181_365: ["invage181to270days", "invage271to365days", "age181to365", "age181to365days", "age181to270days", "age271to365days", "181to365days", "181365days"],
  age_365_plus: ["invage365plusdays", "age365plus", "age365plusdays", "365plusdays", "over365days", "morethan365days", "365days"],
  received_on: ["receivedon", "receiveddate", "inwarddate", "grndate", "receiptdate", "dateofreceipt", "batchdate", "datereceived"],
  book_qty: ["bookqty", "booksqty", "systemqty", "systemstock", "bookstock", "expectedqty", "erpqty", "recordedqty", "systemquantity"],
  counted_qty: ["countedqty", "physicalqty", "physicalcount", "physicalstock", "actualqty", "countqty", "auditqty", "counted", "physicalquantity"],
  unit_cost: ["unitcost", "cost", "costprice", "cogs", "landedcost", "purchaseprice", "costperunit"],
  lead_time_days: ["leadtime", "leadtimedays", "supplierleadtime", "leadtimeindays"],
  moq: ["moq", "minorderqty", "minimumorderquantity", "minimumorderqty", "casepack", "cartonqty"],
  as_of: ["snapshotdate", "asof", "asondate", "stockdate", "reportdate", "date"],
} as const;

const SALES_COLUMNS = {
  sku: SKU,
  date: ["date", "orderdate", "shipmentdate", "purchasedate", "solddate", "saledate", "day", "week", "weekstarting", "weekstart", "invoicedate", "dispatchdate", "orderedon", "shippeddate"],
  units: ["units", "unitssold", "qty", "quantity", "quantitysold", "qtysold", "orderedunits", "unitsordered", "shippedquantity", "quantityshipped", "saleunits", "salesunits", "netunits"],
  channel: ["channel", "marketplace", "platform", "saleschannel", "store"],
  status: ["status", "orderstatus", "orderitemstatus", "itemstatus"],
} as const;

type StockColumn = keyof typeof STOCK_COLUMNS;
type SalesColumn = keyof typeof SALES_COLUMNS;

/** Maps every column to a field; some fields (inbound, ages) can take several columns that are added up. */
function mapHeaders<C extends string>(headers: string[], columns: Record<C, readonly string[]>) {
  const map: Partial<Record<C, number[]>> = {};
  const multi = new Set<string>(["inbound", "age_181_365"]);
  headers.forEach((h, i) => {
    const key = squash(h);
    if (!key) return;
    for (const col of Object.keys(columns) as C[]) {
      if (!columns[col].includes(key)) continue;
      if (map[col] && !multi.has(col)) continue;
      (map[col] ??= []).push(i);
      return;
    }
  });
  return map;
}

const cellText = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

function findHeader<C extends string>(grid: unknown[][], columns: Record<C, readonly string[]>, required: NoInfer<C>[]) {
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    const map = mapHeaders(grid[i].map(cellText), columns);
    if (required.every((c) => map[c])) return { index: i, map };
  }
  return null;
}

/** Guesses what a file holds from its headers. */
export function guessFileKind(grid: unknown[][], fileName = ""): { kind: "stock" | "sales"; source: StockSource; channel: SalesChannel | null } {
  const headers = grid.slice(0, 10).flat().map((c) => squash(cellText(c)));
  const has = (list: readonly string[]) => headers.some((h) => list.includes(h));
  const stockOnly = [...STOCK_COLUMNS.available.filter((c) => !["qty", "quantity"].includes(c)), ...STOCK_COLUMNS.age_0_90, ...STOCK_COLUMNS.book_qty, ...STOCK_COLUMNS.counted_qty];
  const salesDate = SALES_COLUMNS.date.filter((c) => c !== "date");
  const kind = has(stockOnly) ? "stock" : has(salesDate) || (has(["date"]) && has(SALES_COLUMNS.units)) ? "sales" : "stock";
  const name = fileName.toLowerCase();
  const amazon = headers.some((h) => h.startsWith("afn") || h.startsWith("invage")) || /amazon|fba|amzn/.test(name);
  const flipkart = /flipkart|fk[_\-\s.]|fbf/.test(name);
  const website = /website|shopify|d2c|woocommerce/.test(name);
  const source: StockSource = amazon ? "amazon" : flipkart ? "flipkart" : "warehouse";
  const channel: SalesChannel | null = amazon ? "amazon" : flipkart ? "flipkart" : website ? "website" : null;
  return { kind, source, channel };
}

// ---------------------------------------------------------------------------
// Stock reports
// ---------------------------------------------------------------------------

export type SheetStockLine = {
  location: string | null;
  sku: string;
  name: string | null;
  available: number;
  inbound: number;
  reserved: number;
  unsellable: number;
  age_0_90: number | null;
  age_91_180: number | null;
  age_181_365: number | null;
  age_365_plus: number | null;
  received_on: string | null;
  book_qty: number | null;
  counted_qty: number | null;
  unit_cost: number | null;
  lead_time_days: number | null;
  moq: number | null;
};

export type StockSheet = {
  lines: SheetStockLine[];
  /** The report date, when the file has one (else the upload date is used). */
  asOf: string | null;
  problems: string[];
  found: { ages: boolean; receivedDates: boolean; counts: boolean; costs: boolean };
};

export const MAX_STOCK_LINES = 5000;
export const MAX_SALES_LINES = 30000;
/** Sales older than this many days before the newest date in a file are not needed for the forecast. */
export const SALES_HISTORY_DAYS = 180;

export function readStockSheet(grid: unknown[][]): StockSheet {
  const found = { ages: false, receivedDates: false, counts: false, costs: false };
  const header = findHeader(grid, STOCK_COLUMNS, ["sku"]);
  if (!header) return { lines: [], asOf: null, problems: ['Couldn\'t find a "SKU" column in the first 10 rows.'], found };
  const cols = header.map;
  const problems: string[] = [];
  if (!cols.available && !cols.counted_qty && !cols.book_qty) {
    return { lines: [], asOf: null, problems: ['No stock column found. Name it "Available" (or "Quantity", "Stock", "Sellable").'], found };
  }
  found.ages = Boolean(cols.age_0_90 || cols.age_91_180 || cols.age_181_365 || cols.age_365_plus);
  found.receivedDates = Boolean(cols.received_on);
  found.counts = Boolean(cols.book_qty && cols.counted_qty);
  found.costs = Boolean(cols.unit_cost);

  const text = (row: unknown[], c: StockColumn) => (cols[c] ? cellText(row[cols[c]![0]]) : "");
  /** Whole number of units: undefined when the cell isn't one, null when empty. */
  const qty = (row: unknown[], c: StockColumn): number | null | undefined => {
    if (!cols[c]) return null;
    let total: number | null = null;
    for (const i of cols[c]!) {
      if (cellText(row[i]) === "") continue;
      const n = parseNumber(row[i]);
      if (n === undefined || n < 0 || !Number.isInteger(n) || n > 10_000_000) return undefined;
      total = (total ?? 0) + n;
    }
    return total;
  };

  const merged = new Map<string, SheetStockLine>();
  const dates: string[] = [];
  grid.slice(header.index + 1).forEach((row, offset) => {
    if (!row.some((c) => cellText(c) !== "")) return;
    const line = header.index + offset + 2;
    const sku = normalizeSku(text(row, "sku"));
    if (!sku) return problems.push(`Line ${line}: no SKU.`);
    if (sku.length > 64) return problems.push(`Line ${line}: SKU is longer than 64 characters.`);
    const values: Partial<Record<StockColumn, number | null>> = {};
    for (const c of ["available", "inbound", "reserved", "unsellable", "age_0_90", "age_91_180", "age_181_365", "age_365_plus", "book_qty", "counted_qty", "moq", "lead_time_days"] as const) {
      const v = qty(row, c);
      if (v === undefined) return problems.push(`Line ${line}: ${c.replace(/_/g, " ")} must be a whole number of 0 or more.`);
      values[c] = v;
    }
    const available = values.available ?? values.counted_qty ?? values.book_qty;
    if (available === null || available === undefined) return problems.push(`Line ${line}: no stock quantity.`);
    if (values.lead_time_days !== null && values.lead_time_days! > 365) return problems.push(`Line ${line}: lead time must be 365 days or less.`);
    let unitCost: number | null = null;
    if (text(row, "unit_cost") !== "") {
      const n = parseNumber(row[cols.unit_cost![0]]);
      if (n === undefined || n < 0 || n >= 10_000_000) return problems.push(`Line ${line}: unit cost must be a number of 0 or more.`);
      unitCost = Math.round(n * 100) / 100;
    }
    const receivedOn = cols.received_on ? dateFrom(row[cols.received_on[0]]) : null;
    if (cols.as_of) {
      const d = dateFrom(row[cols.as_of[0]]);
      if (d) dates.push(d);
    }
    const location = text(row, "location").slice(0, 120) || null;
    const key = `${sku}|${location ?? ""}|${receivedOn ?? ""}`;
    const prev = merged.get(key);
    const add = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
    if (prev) {
      // The same SKU and place twice (e.g. one row per condition): add the units up.
      prev.available += available;
      prev.inbound += values.inbound ?? 0;
      prev.reserved += values.reserved ?? 0;
      prev.unsellable += values.unsellable ?? 0;
      prev.age_0_90 = add(prev.age_0_90, values.age_0_90 ?? null);
      prev.age_91_180 = add(prev.age_91_180, values.age_91_180 ?? null);
      prev.age_181_365 = add(prev.age_181_365, values.age_181_365 ?? null);
      prev.age_365_plus = add(prev.age_365_plus, values.age_365_plus ?? null);
      prev.book_qty = add(prev.book_qty, values.book_qty ?? null);
      prev.counted_qty = add(prev.counted_qty, values.counted_qty ?? null);
      return;
    }
    merged.set(key, {
      location,
      sku,
      name: text(row, "name").slice(0, 300) || null,
      available,
      inbound: values.inbound ?? 0,
      reserved: values.reserved ?? 0,
      unsellable: values.unsellable ?? 0,
      age_0_90: values.age_0_90 ?? null,
      age_91_180: values.age_91_180 ?? null,
      age_181_365: values.age_181_365 ?? null,
      age_365_plus: values.age_365_plus ?? null,
      received_on: receivedOn,
      book_qty: values.book_qty ?? null,
      counted_qty: values.counted_qty ?? null,
      unit_cost: unitCost,
      lead_time_days: values.lead_time_days ?? null,
      moq: values.moq && values.moq > 0 ? values.moq : null,
    });
  });
  const asOf = dates.length ? dates.sort()[dates.length - 1] : null;
  return { lines: [...merged.values()], asOf, problems, found };
}

// ---------------------------------------------------------------------------
// Sales history
// ---------------------------------------------------------------------------

export type SheetSalesLine = { sku: string; channel: SalesChannel; sold_on: string; units: number };

export type SalesSheet = {
  lines: SheetSalesLine[];
  periodStart: string | null;
  periodEnd: string | null;
  /** Whether the file says which channel each row is from. */
  hasChannel: boolean;
  /** Rows left out on purpose (cancelled orders, history older than 180 days). */
  skipped: { cancelled: number; old: number };
  problems: string[];
};

export function readSalesSheet(grid: unknown[][], defaultChannel: SalesChannel): SalesSheet {
  const empty = { lines: [], periodStart: null, periodEnd: null, hasChannel: false, skipped: { cancelled: 0, old: 0 } };
  const header = findHeader(grid, SALES_COLUMNS, ["sku", "date", "units"]);
  if (!header) return { ...empty, problems: ['Couldn\'t find "SKU", "Date" and "Units" columns in the first 10 rows.'] };
  const cols = header.map;
  const problems: string[] = [];
  const get = (row: unknown[], c: SalesColumn) => (cols[c] ? cellText(row[cols[c]![0]]) : "");
  const totals = new Map<string, SheetSalesLine>();
  let cancelled = 0;

  grid.slice(header.index + 1).forEach((row, offset) => {
    if (!row.some((c) => cellText(c) !== "")) return;
    const line = header.index + offset + 2;
    const sku = normalizeSku(get(row, "sku"));
    if (!sku) return problems.push(`Line ${line}: no SKU.`);
    if (sku.length > 64) return problems.push(`Line ${line}: SKU is longer than 64 characters.`);
    if (/cancel/i.test(get(row, "status"))) {
      cancelled += 1;
      return;
    }
    const date = dateFrom(row[cols.date![0]]);
    if (!date || Number.isNaN(dayNumber(date))) return problems.push(`Line ${line}: date not understood (use 2026-12-01 or 01/12/2026).`);
    const units = parseNumber(row[cols.units![0]]);
    if (units === undefined || units < 0 || !Number.isInteger(units) || units > 10_000_000) return problems.push(`Line ${line}: units must be a whole number of 0 or more.`);
    const channel = cols.channel && get(row, "channel") ? (marketplaceFrom(get(row, "channel")) as SalesChannel) : defaultChannel;
    const key = `${sku}|${channel}|${date}`;
    const prev = totals.get(key);
    if (prev) prev.units += units;
    else totals.set(key, { sku, channel, sold_on: date, units });
  });

  let lines = [...totals.values()];
  let old = 0;
  if (lines.length) {
    const newest = Math.max(...lines.map((l) => dayNumber(l.sold_on)));
    const kept = lines.filter((l) => newest - dayNumber(l.sold_on) < SALES_HISTORY_DAYS);
    old = lines.length - kept.length;
    lines = kept;
  }
  const days = lines.map((l) => l.sold_on).sort();
  return {
    lines,
    periodStart: days[0] ?? null,
    periodEnd: days[days.length - 1] ?? null,
    hasChannel: Boolean(cols.channel),
    skipped: { cancelled, old },
    problems,
  };
}
