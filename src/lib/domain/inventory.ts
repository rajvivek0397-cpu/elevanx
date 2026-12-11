// Inventory & Warehouse agent: every number is worked out here in plain code
// (stock by place, ageing, days of cover, demand forecast, reorder and FBA
// plans, stock-out alerts, warehouse reconciliation). Pure functions, so the
// tests can check them and Claude only ever interprets the results.

export const STOCK_SOURCES = ["amazon", "flipkart", "warehouse", "other"] as const;
export type StockSource = (typeof STOCK_SOURCES)[number];

export const SALES_CHANNELS = ["amazon", "flipkart", "website", "other"] as const;
export type SalesChannel = (typeof SALES_CHANNELS)[number];

export const STOCK_SOURCE_LABELS: Record<StockSource, string> = {
  amazon: "Amazon FBA",
  flipkart: "Flipkart warehouse",
  warehouse: "Own warehouse",
  other: "Other location",
};

export const SALES_CHANNEL_LABELS: Record<SalesChannel, string> = {
  amazon: "Amazon",
  flipkart: "Flipkart",
  website: "Website",
  other: "Other",
};

/** Marketplace warehouses that only sell through their own marketplace. */
export const MARKETPLACE_WAREHOUSES = ["amazon", "flipkart"] as const;
export type MarketplaceWarehouse = (typeof MARKETPLACE_WAREHOUSES)[number];

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export type InventorySettings = {
  version: 1;
  /** Days from placing a supplier order to having the stock in your warehouse. */
  leadTimeDays: number;
  /** Extra days of stock kept as a buffer against late orders or a sales spike. */
  safetyDays: number;
  /** Days of sales a new supplier order should cover once it arrives. */
  orderCoverDays: number;
  /** More days of stock than this counts as overstock. */
  overstockDays: number;
  /** Days of sales to keep at Amazon FBA and Flipkart warehouses. */
  marketplaceCoverDays: number;
  /** Days to get a shipment from your warehouse live at Amazon FBA or Flipkart. */
  transferDays: number;
};

export const DEFAULT_INVENTORY_SETTINGS: InventorySettings = {
  version: 1,
  leadTimeDays: 30,
  safetyDays: 14,
  orderCoverDays: 60,
  overstockDays: 120,
  marketplaceCoverDays: 30,
  transferDays: 10,
};

export const SETTING_LIMITS: Record<Exclude<keyof InventorySettings, "version">, { min: number; max: number; label: string }> = {
  leadTimeDays: { min: 0, max: 365, label: "Supplier lead time" },
  safetyDays: { min: 0, max: 180, label: "Safety stock" },
  orderCoverDays: { min: 1, max: 365, label: "Order covers" },
  overstockDays: { min: 30, max: 730, label: "Overstock after" },
  marketplaceCoverDays: { min: 1, max: 180, label: "Stock to keep at FBA / Flipkart" },
  transferDays: { min: 0, max: 60, label: "Time to send stock to FBA / Flipkart" },
};

/** Fills gaps and clamps a stored settings object (it may be from an older version). */
export function normaliseInventorySettings(raw: unknown): InventorySettings {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULT_INVENTORY_SETTINGS };
  for (const key of Object.keys(SETTING_LIMITS) as (keyof typeof SETTING_LIMITS)[]) {
    const v = src[key];
    if (typeof v === "number" && Number.isFinite(v)) {
      const { min, max } = SETTING_LIMITS[key];
      out[key] = Math.min(max, Math.max(min, Math.round(v)));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Dates (whole days, UTC, so time zones never shift a date)
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;
export const dayNumber = (iso: string) => Math.floor(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / DAY_MS);
export const isoFromDay = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// Inputs
// ---------------------------------------------------------------------------

export type StockLine = {
  source: StockSource;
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
  /** Date the report was counted (from its upload). */
  as_of: string | null;
};

export type SalesLine = { sku: string; channel: SalesChannel; sold_on: string; units: number };

export type InventoryInputs = {
  stock: StockLine[];
  sales: SalesLine[];
  settings: InventorySettings;
  /** Unit cost per SKU from the Pricing agent, used when the stock sheet has none. */
  pricingCosts?: Map<string, number>;
  /** SKUs in the brand's product catalogue (empty when there is no catalogue). */
  catalogueSkus?: Set<string>;
  /** Product names from the catalogue, used when the stock sheet has none. */
  catalogueNames?: Map<string, string>;
};

// ---------------------------------------------------------------------------
// Demand forecast
// ---------------------------------------------------------------------------

export type SalesWindow = {
  /** First and last day the sales history covers. */
  start: number;
  end: number;
  /** True when every date is 7 days apart (weekly totals dated by week start). */
  weekly: boolean;
  days: number;
};

/** The period covered by the sales history, or null without sales. */
export function salesWindow(sales: SalesLine[]): SalesWindow | null {
  if (!sales.length) return null;
  const days = [...new Set(sales.map((s) => dayNumber(s.sold_on)))].sort((a, b) => a - b);
  const weekly = days.length > 1 && days.every((d) => (d - days[0]) % 7 === 0);
  const start = days[0];
  const end = days[days.length - 1] + (weekly ? 6 : 0);
  return { start, end, weekly, days: end - start + 1 };
}

export type Forecast = {
  /** Expected units per day. */
  daily: number;
  unitsLast28: number;
  unitsLast90: number;
  /** % change of the last 28 days against the 28 before; null without enough history. */
  trendPct: number | null;
};

/**
 * Forecast daily sales = 60% of the last 4 weeks' daily average + 40% of the
 * last 12 weeks' (or the average of what history there is, when it's shorter
 * than 8 weeks). Recent sales count more, but one odd week can't swing it.
 */
export function forecastDemand(sales: { day: number; units: number }[], window: SalesWindow): Forecast {
  const { end, days: span } = window;
  let u28 = 0;
  let u90 = 0;
  let prev28 = 0;
  for (const s of sales) {
    const age = end - s.day;
    if (age < 0) continue;
    if (age < 28) u28 += s.units;
    else if (age < 56) prev28 += s.units;
    if (age < 90) u90 += s.units;
  }
  const avg28 = u28 / Math.min(28, span);
  const avg90 = u90 / Math.min(90, span);
  const daily = span >= 56 ? 0.6 * avg28 + 0.4 * avg90 : avg28;
  const trendPct = span >= 56 && prev28 > 0 ? round1(((u28 - prev28) / prev28) * 100) : null;
  return { daily: round2(daily), unitsLast28: u28, unitsLast90: u90, trendPct };
}

// ---------------------------------------------------------------------------
// Per-SKU analysis
// ---------------------------------------------------------------------------

export type SkuStatus = "out_of_stock" | "critical" | "reorder" | "healthy" | "overstock" | "not_selling" | "no_stock_data" | "no_sales_data";

export const SKU_STATUS_LABELS: Record<SkuStatus, string> = {
  out_of_stock: "Out of stock",
  critical: "Will run out",
  reorder: "Reorder now",
  healthy: "Healthy",
  overstock: "Overstock",
  not_selling: "Not selling",
  no_stock_data: "No stock report",
  no_sales_data: "No sales data",
};

/** Most urgent first; used to sort the SKU table. */
export const SKU_STATUS_ORDER: SkuStatus[] = ["out_of_stock", "critical", "reorder", "not_selling", "overstock", "healthy", "no_stock_data", "no_sales_data"];

export type Ageing = { d0_90: number; d91_180: number; d181_365: number; d365_plus: number; unknown: number };

export type PlaceStock = { available: number; inbound: number; reserved: number; unsellable: number; locations: string[] };

export type MarketplacePlan = {
  place: MarketplaceWarehouse;
  available: number;
  inbound: number;
  /** Expected sales per day on that marketplace. */
  daily: number;
  coverDays: number | null;
  status: "out_of_stock" | "low" | "ok" | "no_sales";
  /** Units to send from your warehouse now (0 when none are needed). */
  sendUnits: number;
  /** Units still missing after sending what your warehouse has. */
  shortUnits: number;
};

export type SkuInventory = {
  sku: string;
  name: string | null;
  places: Partial<Record<StockSource, PlaceStock>>;
  available: number;
  inbound: number;
  unsellable: number;
  unitCost: number | null;
  stockValue: number | null;
  ageing: Ageing;
  agedUnits: number;
  forecast: Forecast & { byChannel: Partial<Record<SalesChannel, number>>; next30: number };
  /** Days the available stock lasts at the forecast rate; null when not selling. */
  coverDays: number | null;
  stockOutDate: string | null;
  leadTimeDays: number;
  moq: number | null;
  reorderPoint: number;
  /** Days left before an order must go to the supplier (0 or less means now). */
  orderInDays: number | null;
  reorderUnits: number;
  status: SkuStatus;
  marketplacePlans: MarketplacePlan[];
  flags: string[];
};

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (ns: (number | null | undefined)[]) => ns.reduce<number>((a, b) => a + (b ?? 0), 0);

/** Ages one stock line: the report's age buckets, else its received date, else unknown. */
export function ageLine(line: StockLine): Ageing {
  const buckets = [line.age_0_90, line.age_91_180, line.age_181_365, line.age_365_plus];
  if (buckets.some((b) => b !== null)) {
    const [a, b, c, d] = buckets.map((x) => x ?? 0);
    return { d0_90: a, d91_180: b, d181_365: c, d365_plus: d, unknown: Math.max(0, line.available - (a + b + c + d)) };
  }
  const empty = { d0_90: 0, d91_180: 0, d181_365: 0, d365_plus: 0, unknown: 0 };
  if (line.received_on && line.as_of) {
    const age = dayNumber(line.as_of) - dayNumber(line.received_on);
    const key = age <= 90 ? "d0_90" : age <= 180 ? "d91_180" : age <= 365 ? "d181_365" : "d365_plus";
    return { ...empty, [key]: line.available };
  }
  return { ...empty, unknown: line.available };
}

function addAgeing(a: Ageing, b: Ageing): Ageing {
  return { d0_90: a.d0_90 + b.d0_90, d91_180: a.d91_180 + b.d91_180, d181_365: a.d181_365 + b.d181_365, d365_plus: a.d365_plus + b.d365_plus, unknown: a.unknown + b.unknown };
}

export type InventoryAnalysis = {
  skus: SkuInventory[];
  window: SalesWindow | null;
  /** Latest stock report date per place. */
  stockDates: Partial<Record<StockSource, string>>;
  reconciliation: Reconciliation;
  summary: InventorySummary;
};

export type CountDifference = { sku: string; location: string | null; book: number; counted: number; difference: number; value: number | null };

export type Reconciliation = {
  countDifferences: CountDifference[];
  /** SKUs that sold in the last 90 days but appear in no stock report. */
  sellingWithoutStock: string[];
  /** SKUs in stock reports that aren't in the brand's product catalogue. */
  notInCatalogue: string[];
  /** SKUs with damaged or unsellable units. */
  unsellable: { sku: string; units: number }[];
};

export type InventorySummary = {
  skuCount: number;
  availableUnits: number;
  inboundUnits: number;
  stockValue: number;
  skusWithoutCost: number;
  agedUnits: number;
  agedValue: number;
  statusCounts: Record<SkuStatus, number>;
  reorderSkus: number;
  reorderUnits: number;
  marketplaceSends: number;
  forecastNext30: number;
  salesDays: number;
  salesFrom: string | null;
  salesTo: string | null;
  weeklySales: boolean;
  reconciliationIssues: number;
};

export function analyseInventory(inputs: InventoryInputs): InventoryAnalysis {
  const { stock, sales, settings } = inputs;
  const window = salesWindow(sales);

  const stockBySku = new Map<string, StockLine[]>();
  for (const line of stock) {
    const list = stockBySku.get(line.sku) ?? [];
    list.push(line);
    stockBySku.set(line.sku, list);
  }
  const salesBySku = new Map<string, Map<SalesChannel, { day: number; units: number }[]>>();
  for (const s of sales) {
    const byCh = salesBySku.get(s.sku) ?? new Map();
    const list = byCh.get(s.channel) ?? [];
    list.push({ day: dayNumber(s.sold_on), units: s.units });
    byCh.set(s.channel, list);
    salesBySku.set(s.sku, byCh);
  }

  const stockDates: Partial<Record<StockSource, string>> = {};
  for (const l of stock) {
    if (l.as_of && (!stockDates[l.source] || l.as_of > stockDates[l.source]!)) stockDates[l.source] = l.as_of;
  }
  // Marketplace warehouses the brand uses at all (there's a stock report for them).
  const usesPlace = new Set(stock.map((l) => l.source));

  const allSkus = [...new Set([...stockBySku.keys(), ...salesBySku.keys()])].sort();
  const skus: SkuInventory[] = [];

  for (const sku of allSkus) {
    const lines = stockBySku.get(sku) ?? [];
    const byChannel = salesBySku.get(sku) ?? new Map<SalesChannel, { day: number; units: number }[]>();
    const flags: string[] = [];

    const places: Partial<Record<StockSource, PlaceStock>> = {};
    let ageing: Ageing = { d0_90: 0, d91_180: 0, d181_365: 0, d365_plus: 0, unknown: 0 };
    for (const l of lines) {
      const p = (places[l.source] ??= { available: 0, inbound: 0, reserved: 0, unsellable: 0, locations: [] });
      p.available += l.available;
      p.inbound += l.inbound;
      p.reserved += l.reserved;
      p.unsellable += l.unsellable;
      if (l.location && !p.locations.includes(l.location)) p.locations.push(l.location);
      ageing = addAgeing(ageing, ageLine(l));
    }
    const available = sum(lines.map((l) => l.available));
    const inbound = sum(lines.map((l) => l.inbound));
    const unsellable = sum(lines.map((l) => l.unsellable));
    const name = lines.find((l) => l.name)?.name ?? inputs.catalogueNames?.get(sku) ?? null;
    const unitCost = lines.find((l) => l.unit_cost !== null)?.unit_cost ?? inputs.pricingCosts?.get(sku) ?? null;
    const leadTimeDays = lines.find((l) => l.lead_time_days !== null)?.lead_time_days ?? settings.leadTimeDays;
    const moq = lines.find((l) => l.moq !== null)?.moq ?? null;

    // Forecast per channel, then the total.
    const channelForecasts: Partial<Record<SalesChannel, number>> = {};
    let forecast: Forecast = { daily: 0, unitsLast28: 0, unitsLast90: 0, trendPct: null };
    if (window) {
      const all: { day: number; units: number }[] = [];
      for (const [ch, list] of byChannel) {
        channelForecasts[ch] = forecastDemand(list, window).daily;
        all.push(...list);
      }
      forecast = forecastDemand(all, window);
    }
    const daily = forecast.daily;

    const coverDays = daily > 0 ? round1(available / daily) : null;
    const position = available + inbound;
    const reorderPoint = Math.ceil(daily * (leadTimeDays + settings.safetyDays));
    const orderInDays = daily > 0 ? Math.floor(position / daily - (leadTimeDays + settings.safetyDays)) : null;
    let reorderUnits = 0;
    // Without any stock report for the SKU there is nothing to reorder against.
    if (lines.length && daily > 0 && position <= reorderPoint) {
      reorderUnits = Math.max(0, Math.ceil(daily * (leadTimeDays + settings.safetyDays + settings.orderCoverDays) - position));
      if (moq && reorderUnits > 0) reorderUnits = Math.ceil(reorderUnits / moq) * moq;
    }

    let status: SkuStatus;
    if (!window) status = "no_sales_data";
    else if (!lines.length) status = "no_stock_data";
    else if (daily > 0 && available === 0) status = "out_of_stock";
    else if (daily > 0 && position / daily < leadTimeDays) status = "critical";
    else if (reorderUnits > 0) status = "reorder";
    else if (available > 0 && forecast.unitsLast90 === 0) status = "not_selling";
    else if (coverDays !== null && coverDays > settings.overstockDays) status = "overstock";
    else status = "healthy";

    // Amazon FBA / Flipkart warehouse plans: only for SKUs that have stock
    // there, so a SKU shipped from your own warehouse (FBM) isn't told to move.
    const warehouseFree = places.warehouse?.available ?? 0;
    let warehouseLeft = warehouseFree;
    const marketplacePlans: MarketplacePlan[] = [];
    for (const place of MARKETPLACE_WAREHOUSES) {
      if (!places[place] || !usesPlace.has(place)) continue;
      const p = places[place]!;
      const d = channelForecasts[place] ?? 0;
      const placeCover = d > 0 ? round1(p.available / d) : null;
      let sendUnits = 0;
      let shortUnits = 0;
      let st: MarketplacePlan["status"] = d > 0 ? "ok" : "no_sales";
      if (d > 0 && p.available === 0) st = "out_of_stock";
      if (d > 0 && (p.available + p.inbound) / d < settings.transferDays + settings.safetyDays) {
        if (st === "ok") st = "low";
        const need = Math.max(0, Math.ceil(d * (settings.transferDays + settings.marketplaceCoverDays) - (p.available + p.inbound)));
        sendUnits = Math.min(need, warehouseLeft);
        shortUnits = need - sendUnits;
        warehouseLeft -= sendUnits;
      }
      marketplacePlans.push({ place, available: p.available, inbound: p.inbound, daily: d, coverDays: placeCover, status: st, sendUnits, shortUnits });
    }

    if (!lines.length && forecast.unitsLast90 > 0) flags.push("Sells but is in no stock report.");
    if (window && window.days < 14) flags.push("Less than 2 weeks of sales history: the forecast is rough.");
    if (unitCost === null && available > 0) flags.push("No unit cost: stock value unknown.");
    if (ageing.d181_365 + ageing.d365_plus > 0) flags.push(`${ageing.d181_365 + ageing.d365_plus} units older than 180 days.`);
    if (unsellable > 0) flags.push(`${unsellable} damaged or unsellable units.`);

    skus.push({
      sku,
      name,
      places,
      available,
      inbound,
      unsellable,
      unitCost,
      stockValue: unitCost === null ? null : round2(available * unitCost),
      ageing,
      agedUnits: ageing.d181_365 + ageing.d365_plus,
      forecast: { ...forecast, byChannel: channelForecasts, next30: Math.round(daily * 30) },
      coverDays,
      stockOutDate: window && coverDays !== null ? isoFromDay(window.end + Math.floor(coverDays)) : null,
      leadTimeDays,
      moq,
      reorderPoint,
      orderInDays,
      reorderUnits,
      status,
      marketplacePlans,
      flags,
    });
  }

  skus.sort((a, b) => SKU_STATUS_ORDER.indexOf(a.status) - SKU_STATUS_ORDER.indexOf(b.status) || (a.coverDays ?? Infinity) - (b.coverDays ?? Infinity) || a.sku.localeCompare(b.sku));

  const reconciliation = reconcile(inputs, skus);
  return { skus, window, stockDates, reconciliation, summary: summarise(skus, window, reconciliation) };
}

function reconcile(inputs: InventoryInputs, skus: SkuInventory[]): Reconciliation {
  const costOf = new Map(skus.map((s) => [s.sku, s.unitCost]));
  const countDifferences: CountDifference[] = [];
  for (const l of inputs.stock) {
    if (l.book_qty === null || l.counted_qty === null || l.book_qty === l.counted_qty) continue;
    const difference = l.counted_qty - l.book_qty;
    const cost = costOf.get(l.sku) ?? null;
    countDifferences.push({ sku: l.sku, location: l.location, book: l.book_qty, counted: l.counted_qty, difference, value: cost === null ? null : round2(difference * cost) });
  }
  countDifferences.sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference));
  const stocked = new Set(inputs.stock.map((l) => l.sku));
  const catalogue = inputs.catalogueSkus;
  return {
    countDifferences,
    sellingWithoutStock: skus.filter((s) => !stocked.has(s.sku) && s.forecast.unitsLast90 > 0).map((s) => s.sku),
    notInCatalogue: catalogue && catalogue.size ? [...stocked].filter((s) => !catalogue.has(s)).sort() : [],
    unsellable: skus.filter((s) => s.unsellable > 0).map((s) => ({ sku: s.sku, units: s.unsellable })),
  };
}

function summarise(skus: SkuInventory[], window: SalesWindow | null, rec: Reconciliation): InventorySummary {
  const statusCounts = Object.fromEntries(SKU_STATUS_ORDER.map((s) => [s, 0])) as Record<SkuStatus, number>;
  for (const s of skus) statusCounts[s.status] += 1;
  return {
    skuCount: skus.length,
    availableUnits: sum(skus.map((s) => s.available)),
    inboundUnits: sum(skus.map((s) => s.inbound)),
    stockValue: round2(sum(skus.map((s) => s.stockValue))),
    skusWithoutCost: skus.filter((s) => s.available > 0 && s.unitCost === null).length,
    agedUnits: sum(skus.map((s) => s.agedUnits)),
    agedValue: round2(sum(skus.map((s) => (s.unitCost === null ? 0 : s.agedUnits * s.unitCost)))),
    statusCounts,
    reorderSkus: skus.filter((s) => s.reorderUnits > 0).length,
    reorderUnits: sum(skus.map((s) => s.reorderUnits)),
    marketplaceSends: sum(skus.map((s) => s.marketplacePlans.filter((p) => p.sendUnits > 0 || p.shortUnits > 0).length)),
    forecastNext30: sum(skus.map((s) => s.forecast.next30)),
    salesDays: window?.days ?? 0,
    salesFrom: window ? isoFromDay(window.start) : null,
    salesTo: window ? isoFromDay(window.end) : null,
    weeklySales: window?.weekly ?? false,
    reconciliationIssues: rec.countDifferences.length + rec.sellingWithoutStock.length + rec.notInCatalogue.length + rec.unsellable.length,
  };
}

// ---------------------------------------------------------------------------
// Alerts: the short "act on this" list at the top of the page
// ---------------------------------------------------------------------------

export type InventoryAlert = {
  severity: "high" | "medium" | "low";
  kind: "stock_out" | "runs_out" | "reorder" | "send_to_marketplace" | "aged" | "not_selling" | "overstock" | "count_mismatch" | "missing_stock";
  sku: string;
  message: string;
};

const units = (n: number) => `${n.toLocaleString("en-IN")} unit${n === 1 ? "" : "s"}`;
const perDay = (n: number) => (n >= 10 ? Math.round(n) : round1(n)).toLocaleString("en-IN");
const wholeDays = (n: number | null) => `${Math.floor(n ?? 0).toLocaleString("en-IN")} day${Math.floor(n ?? 0) === 1 ? "" : "s"}`;

export function buildAlerts(analysis: InventoryAnalysis, settings: InventorySettings): InventoryAlert[] {
  const alerts: InventoryAlert[] = [];
  for (const s of analysis.skus) {
    if (s.status === "out_of_stock") {
      alerts.push({ severity: "high", kind: "stock_out", sku: s.sku, message: `Out of stock everywhere while selling about ${perDay(s.forecast.daily)} a day.${s.reorderUnits ? ` Order ${units(s.reorderUnits)}.` : ""}` });
    } else if (s.status === "critical") {
      alerts.push({
        severity: "high",
        kind: "runs_out",
        sku: s.sku,
        message: `Runs out in about ${wholeDays(s.coverDays)}${s.stockOutDate ? ` (around ${s.stockOutDate})` : ""}, before a new order can arrive (${s.leadTimeDays} days). Order ${units(s.reorderUnits)} now.`,
      });
    } else if (s.status === "reorder") {
      alerts.push({ severity: "medium", kind: "reorder", sku: s.sku, message: `Reached the reorder point. Order ${units(s.reorderUnits)} to cover ${settings.orderCoverDays} days after it arrives.` });
    }
    for (const p of s.marketplacePlans) {
      const label = STOCK_SOURCE_LABELS[p.place];
      if (p.sendUnits > 0 || p.shortUnits > 0) {
        alerts.push({
          severity: p.status === "out_of_stock" ? "high" : "medium",
          kind: "send_to_marketplace",
          sku: s.sku,
          message:
            (p.status === "out_of_stock" ? `Out of stock at ${label}. ` : `Only ${wholeDays(p.coverDays)} of stock at ${label}. `) +
            (p.sendUnits > 0 ? `Send ${units(p.sendUnits)} from your warehouse` : "No stock left in your warehouse to send") +
            (p.shortUnits > 0 ? `; ${units(p.shortUnits)} more are needed.` : "."),
        });
      }
    }
    if (s.agedUnits > 0) {
      alerts.push({ severity: "medium", kind: "aged", sku: s.sku, message: `${units(s.agedUnits)} older than 180 days. Plan a sale or bundle; marketplaces may charge for aged stock.` });
    }
    if (s.status === "not_selling") {
      alerts.push({ severity: "low", kind: "not_selling", sku: s.sku, message: `${units(s.available)} in stock but no sales in the last 90 days.` });
    } else if (s.status === "overstock") {
      alerts.push({ severity: "low", kind: "overstock", sku: s.sku, message: `About ${wholeDays(s.coverDays)} of stock, more than the ${settings.overstockDays}-day limit. Pause reorders.` });
    }
  }
  for (const d of analysis.reconciliation.countDifferences) {
    alerts.push({
      severity: Math.abs(d.difference) >= 10 ? "medium" : "low",
      kind: "count_mismatch",
      sku: d.sku,
      message: `Physical count ${d.counted} vs system ${d.book}${d.location ? ` at ${d.location}` : ""} (${d.difference > 0 ? "+" : ""}${d.difference}). Recount and fix the system stock.`,
    });
  }
  for (const sku of analysis.reconciliation.sellingWithoutStock) {
    alerts.push({ severity: "medium", kind: "missing_stock", sku, message: "Sold in the last 90 days but is in no stock report. Add it to the stock sheet." });
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);
}
