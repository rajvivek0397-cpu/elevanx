// Reads ad reports (CSV or Excel, already turned into a grid of cells):
// Amazon Sponsored Products campaign, advertised product and search term
// reports, Flipkart Ads (PLA) campaign, product and keyword reports, and a
// total sales file per SKU (Amazon Business Report, Flipkart sales report)
// for TACoS. Plain code, pure, so the browser can preview a file and the
// server re-checks everything.

import { normalizeSku } from "./format";
import { parseNumber } from "./product-intelligence";
import { dateFrom } from "./pricing-sheet";
import type { AdLine, AdsMarketplace, AdsReportType } from "./ads";

const squash = (h: string) => h.toLowerCase().replace(/[\s_\-().:/#%₹?]/g, "");

// Aliases are in order of preference: when a file has two matching columns, the earlier alias wins.
const COLUMNS = {
  campaign: ["campaignname", "campaign", "campaigntitle", "campaignid"],
  ad_group: ["adgroupname", "adgroup", "adgroupid"],
  sku: ["advertisedsku", "sku", "sellersku", "merchantsku", "skuid", "msku", "yoursku", "skucode"],
  /** Used as the SKU when a file has no SKU column (product reports keyed by ASIN or FSN). */
  product_id: ["advertisedasin", "childasin", "asin", "fsn", "fsnid", "productid", "listingid"],
  product_name: ["productname", "title", "producttitle", "itemname", "product"],
  search_term: ["customersearchterm", "searchterm", "searchquery", "query", "keywordsearched", "usersearchquery"],
  targeting: ["targeting", "keyword", "keywordtext", "target", "attributedkeyword", "biddedkeyword"],
  match_type: ["matchtype", "keywordmatchtype", "keywordtype"],
  impressions: ["impressions", "views", "adviews", "impr", "totalimpressions"],
  clicks: ["clicks", "adclicks", "totalclicks"],
  spend: ["spend", "adspend", "totalspend", "spends", "spendinr", "amountspent", "budgetspent", "adcost", "cost", "totaladspend"],
  sales: [
    "7daytotalsales",
    "14daytotalsales",
    "30daytotalsales",
    "totalsales",
    "sales",
    "adsales",
    "attributedsales",
    "totalrevenue",
    "revenue",
    "orderedproductsales",
    "finalsaleamount",
    "saleamount",
    "gmv",
    "netsales",
  ],
  /** Flipkart splits revenue into direct and indirect: added up when there is no total. */
  sales_parts: ["directrevenue", "indirectrevenue", "directsales", "indirectsales"],
  orders: ["7daytotalorders", "14daytotalorders", "30daytotalorders", "totalorders", "orders", "unitsordered", "totalorderitems", "conversions", "totalconversions", "totalunitssold", "unitssold", "units", "quantity", "qty"],
  orders_parts: ["directunitssold", "indirectunitssold", "directconversions", "indirectconversions", "directorders", "indirectorders"],
  date: ["date", "day", "reportdate", "orderdate"],
  start_date: ["startdate", "fromdate", "periodstart"],
  end_date: ["enddate", "todate", "periodend"],
} as const;

type Column = keyof typeof COLUMNS;
type HeaderMap = Partial<Record<Column, number[]>>;

const MULTI = new Set<Column>(["sales_parts", "orders_parts"]);

function mapHeaders(headers: string[]): HeaderMap {
  const map: HeaderMap = {};
  const rank: Partial<Record<Column, number>> = {};
  headers.forEach((h, i) => {
    const key = squash(h);
    if (!key) return;
    for (const col of Object.keys(COLUMNS) as Column[]) {
      const at = (COLUMNS[col] as readonly string[]).indexOf(key);
      if (at === -1) continue;
      if (MULTI.has(col)) (map[col] ??= []).push(i);
      else if (rank[col] === undefined || at < rank[col]!) {
        map[col] = [i];
        rank[col] = at;
      }
      return;
    }
  });
  return map;
}

const cellText = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Dates as YYYY-MM-DD, also from report styles like "Dec 01, 2026" and "01-Dec-2026". */
export function adDate(value: unknown): string | null {
  const d = dateFrom(value);
  if (d) return d;
  const s = cellText(value).toLowerCase();
  let m = s.match(/^([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTHS.includes(m[1])) return `${m[3]}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s-,]+(\d{4})/);
  if (m && MONTHS.includes(m[2])) return `${m[3]}-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

function findHeader(grid: unknown[][]) {
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    const map = mapHeaders(grid[i].map(cellText));
    const keyed = map.campaign || map.sku || map.product_id || map.search_term;
    const numbers = map.spend || map.sales || map.sales_parts || map.clicks;
    if (keyed && numbers) return { index: i, map };
  }
  return null;
}

/** Guesses the marketplace and report type from the headers and file name. */
export function guessAdsFile(grid: unknown[][], fileName = ""): { marketplace: AdsMarketplace; reportType: AdsReportType } {
  const header = findHeader(grid);
  const map = header?.map ?? {};
  const raw = header ? grid[header.index].map((c) => squash(cellText(c))) : [];
  const name = fileName.toLowerCase();
  const flipkart = /flipkart|\bfk[_\-\s.]|(^|[^a-z])pla([^a-z]|$)/.test(name) || raw.some((h) => ["fsn", "fsnid", "views", "directrevenue", "directunitssold"].includes(h));
  const reportType: AdsReportType = !map.spend && !map.clicks
    ? "total_sales"
    : map.search_term
      ? "search_term"
      : map.sku || map.product_id
        ? "product"
        : /search|query|keyword/.test(name)
          ? "search_term"
          : "campaign";
  return { marketplace: flipkart ? "flipkart" : "amazon", reportType };
}

export type AdsSheet = {
  lines: AdLine[];
  periodStart: string | null;
  periodEnd: string | null;
  problems: string[];
  /** Summary rows ("Total") left out so nothing is counted twice. */
  skippedTotals: number;
};

export const MAX_AD_LINES = 10000;

export function readAdsSheet(grid: unknown[][], marketplace: AdsMarketplace, reportType: AdsReportType): AdsSheet {
  const empty = { lines: [], periodStart: null, periodEnd: null, skippedTotals: 0 };
  const header = findHeader(grid);
  if (!header) {
    return { ...empty, problems: ['Couldn\'t find the report headers in the first 10 rows. The file needs a "Campaign Name", "SKU" or "Search term" column and a "Spend" or "Sales" column.'] };
  }
  const cols = header.map;
  const problems: string[] = [];
  const needs: Record<AdsReportType, [Column[], string][]> = {
    campaign: [[["campaign"], '"Campaign Name"'], [["spend"], '"Spend"']],
    product: [[["sku", "product_id"], '"Advertised SKU" (or ASIN / FSN)'], [["spend"], '"Spend"']],
    search_term: [[["search_term"], '"Customer Search Term" (or "Query")'], [["spend"], '"Spend"']],
    total_sales: [[["sku", "product_id"], '"SKU"'], [["sales", "sales_parts"], '"Ordered Product Sales" (or "Sales")']],
  };
  const missing = needs[reportType].filter(([alts]) => !alts.some((c) => cols[c])).map(([, label]) => label);
  if (missing.length) return { ...empty, problems: [`This doesn't look like a ${reportType.replace("_", " ")} file: no ${missing.join(" or ")} column.`] };

  const text = (row: unknown[], c: Column, max: number) => (cols[c] ? cellText(row[cols[c]![0]]).slice(0, max) : "");
  /** Adds up the cells of a field; undefined when a cell isn't a number of 0 or more. */
  const num = (row: unknown[], c: Column): number | undefined => {
    let total = 0;
    for (const i of cols[c] ?? []) {
      if (cellText(row[i]) === "" || cellText(row[i]) === "-") continue;
      const n = parseNumber(row[i]);
      if (n === undefined || n < 0 || n > 1e10) return undefined;
      total += n;
    }
    return total;
  };
  const salesCol: Column = cols.sales ? "sales" : "sales_parts";
  const ordersCol: Column = cols.orders ? "orders" : "orders_parts";

  const merged = new Map<string, AdLine>();
  const dates: string[] = [];
  let skippedTotals = 0;
  grid.slice(header.index + 1).forEach((row, offset) => {
    if (!row.some((c) => cellText(c) !== "")) return;
    const line = header.index + offset + 2;
    const campaign = text(row, "campaign", 300) || null;
    const skuRaw = text(row, "sku", 64) || text(row, "product_id", 64);
    const firstCell = cellText(row.find((c) => cellText(c) !== ""));
    if (/^(grand\s*)?totals?:?$/i.test(firstCell) || /^totals?$/i.test(campaign ?? "") || /^totals?$/i.test(skuRaw)) {
      skippedTotals += 1;
      return;
    }
    const sku = skuRaw ? normalizeSku(skuRaw) : null;
    const searchTerm = text(row, "search_term", 300).toLowerCase().replace(/\s+/g, " ") || null;
    if (reportType === "campaign" && !campaign) return problems.push(`Line ${line}: no campaign name.`);
    if ((reportType === "product" || reportType === "total_sales") && !sku) return problems.push(`Line ${line}: no SKU.`);
    if (reportType === "search_term" && !searchTerm) return problems.push(`Line ${line}: no search term.`);

    const values = { impressions: num(row, "impressions"), clicks: num(row, "clicks"), spend: num(row, "spend"), orders: num(row, ordersCol), sales: num(row, salesCol) };
    const bad = (Object.keys(values) as (keyof typeof values)[]).find((k) => values[k] === undefined);
    if (bad) return problems.push(`Line ${line}: ${bad} must be a number of 0 or more.`);
    for (const c of ["date", "start_date", "end_date"] as const) {
      if (!cols[c]) continue;
      const d = adDate(row[cols[c]![0]]);
      if (d) dates.push(d);
    }
    const targeting = text(row, "targeting", 300) || null;
    const matchType = text(row, "match_type", 40).toLowerCase() || null;
    const adGroup = text(row, "ad_group", 300) || null;
    const key = [campaign, adGroup, sku, searchTerm, targeting, matchType].join("|");
    const prev = merged.get(key);
    if (prev) {
      // The same line on several days (daily reports): add them up.
      prev.impressions += Math.round(values.impressions!);
      prev.clicks += Math.round(values.clicks!);
      prev.spend += values.spend!;
      prev.orders += Math.round(values.orders!);
      prev.sales += values.sales!;
      return;
    }
    merged.set(key, {
      marketplace,
      report_type: reportType,
      campaign,
      ad_group: adGroup,
      sku,
      product_name: text(row, "product_name", 300) || null,
      search_term: searchTerm,
      targeting,
      match_type: matchType,
      impressions: Math.round(values.impressions!),
      clicks: Math.round(values.clicks!),
      spend: values.spend!,
      orders: Math.round(values.orders!),
      sales: values.sales!,
    });
  });
  const lines = [...merged.values()].map((l) => ({ ...l, spend: Math.round(l.spend * 100) / 100, sales: Math.round(l.sales * 100) / 100 }));
  dates.sort();
  return { lines, periodStart: dates[0] ?? null, periodEnd: dates[dates.length - 1] ?? null, problems, skippedTotals };
}
