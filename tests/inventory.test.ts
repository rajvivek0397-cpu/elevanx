import { describe, expect, it } from "vitest";
import {
  DEFAULT_INVENTORY_SETTINGS,
  ageLine,
  analyseInventory,
  buildAlerts,
  dayNumber,
  forecastDemand,
  isoFromDay,
  normaliseInventorySettings,
  salesWindow,
  type SalesLine,
  type StockLine,
} from "@/lib/domain/inventory";
import { guessFileKind, readSalesSheet, readStockSheet } from "@/lib/domain/inventory-sheet";

const line = (over: Partial<StockLine> & Pick<StockLine, "sku" | "available">): StockLine => ({
  source: "warehouse",
  location: null,
  name: null,
  inbound: 0,
  reserved: 0,
  unsellable: 0,
  age_0_90: null,
  age_91_180: null,
  age_181_365: null,
  age_365_plus: null,
  received_on: null,
  book_qty: null,
  counted_qty: null,
  unit_cost: null,
  lead_time_days: null,
  moq: null,
  as_of: "2026-12-10",
  ...over,
});

/** `perDay` units every day for `days` days ending 2026-12-10. */
function dailySales(sku: string, channel: SalesLine["channel"], perDay: number, days: number): SalesLine[] {
  const end = dayNumber("2026-12-10");
  return Array.from({ length: days }, (_, i) => ({ sku, channel, sold_on: isoFromDay(end - i), units: perDay }));
}

describe("settings", () => {
  it("fills defaults and clamps", () => {
    expect(normaliseInventorySettings(null)).toEqual(DEFAULT_INVENTORY_SETTINGS);
    const s = normaliseInventorySettings({ leadTimeDays: 999, safetyDays: -3, orderCoverDays: 45.6 });
    expect(s.leadTimeDays).toBe(365);
    expect(s.safetyDays).toBe(0);
    expect(s.orderCoverDays).toBe(46);
  });
});

describe("forecast", () => {
  it("finds the sales window and spots weekly totals", () => {
    const daily = salesWindow(dailySales("A", "amazon", 1, 10))!;
    expect(daily.days).toBe(10);
    expect(daily.weekly).toBe(false);
    const weekly = salesWindow([
      { sku: "A", channel: "amazon", sold_on: "2026-11-02", units: 7 },
      { sku: "A", channel: "amazon", sold_on: "2026-11-09", units: 7 },
    ])!;
    expect(weekly.weekly).toBe(true);
    expect(isoFromDay(weekly.end)).toBe("2026-11-15");
    expect(weekly.days).toBe(14);
  });

  it("blends the last 4 and 12 weeks and reports the trend", () => {
    const end = dayNumber("2026-12-10");
    // 90 days: 2/day for the oldest 62 days, 4/day for the last 28.
    const sales = Array.from({ length: 90 }, (_, i) => ({ day: end - i, units: i < 28 ? 4 : 2 }));
    const f = forecastDemand(sales, { start: end - 89, end, weekly: false, days: 90 });
    const avg90 = (28 * 4 + 62 * 2) / 90;
    expect(f.daily).toBeCloseTo(0.6 * 4 + 0.4 * avg90, 2);
    expect(f.trendPct).toBe(100);
    expect(f.unitsLast28).toBe(112);
  });

  it("uses the plain average when history is short", () => {
    const end = dayNumber("2026-12-10");
    const f = forecastDemand([{ day: end, units: 20 }], { start: end - 9, end, weekly: false, days: 10 });
    expect(f.daily).toBe(2);
    expect(f.trendPct).toBeNull();
  });
});

describe("ageing", () => {
  it("uses age buckets, then received dates", () => {
    expect(ageLine(line({ sku: "A", available: 100, age_0_90: 60, age_181_365: 30 }))).toEqual({ d0_90: 60, d91_180: 0, d181_365: 30, d365_plus: 0, unknown: 10 });
    expect(ageLine(line({ sku: "A", available: 50, received_on: "2026-04-01" })).d181_365).toBe(50);
    expect(ageLine(line({ sku: "A", available: 50, received_on: "2025-11-01" })).d365_plus).toBe(50);
    expect(ageLine(line({ sku: "A", available: 50 })).unknown).toBe(50);
  });
});

describe("analyseInventory", () => {
  const settings = DEFAULT_INVENTORY_SETTINGS; // lead 30, safety 14, order covers 60

  it("flags a stock-out and works out the reorder quantity", () => {
    const a = analyseInventory({ stock: [line({ sku: "A", available: 0 })], sales: dailySales("A", "website", 2, 60), settings });
    const s = a.skus[0];
    expect(s.status).toBe("out_of_stock");
    expect(s.forecast.daily).toBe(2);
    expect(s.reorderUnits).toBe(2 * (30 + 14 + 60));
  });

  it("rounds reorders up to the MOQ and uses the per-SKU lead time", () => {
    const a = analyseInventory({ stock: [line({ sku: "A", available: 50, moq: 100, lead_time_days: 20 })], sales: dailySales("A", "website", 2, 60), settings });
    const s = a.skus[0];
    // Cover 25 days >= 20-day lead time, but 50 <= reorder point 2 * (20 + 14) = 68.
    expect(s.status).toBe("reorder");
    expect(s.reorderPoint).toBe(68);
    expect(s.reorderUnits).toBe(200); // need 2 * 94 - 50 = 138, rounded up to 2 x MOQ
  });

  it("marks healthy, overstock and not-selling SKUs", () => {
    const sales = [...dailySales("OK", "website", 1, 60), ...dailySales("BIG", "website", 1, 60)];
    const stock = [line({ sku: "OK", available: 80 }), line({ sku: "BIG", available: 500 }), line({ sku: "DEAD", available: 30 })];
    const a = analyseInventory({ stock, sales, settings });
    const by = Object.fromEntries(a.skus.map((s) => [s.sku, s.status]));
    expect(by).toEqual({ OK: "healthy", BIG: "overstock", DEAD: "not_selling" });
  });

  it("doesn't reorder a SKU that is in no stock report", () => {
    const a = analyseInventory({ stock: [], sales: dailySales("A", "website", 2, 30), settings });
    expect(a.skus[0].status).toBe("no_stock_data");
    expect(a.skus[0].reorderUnits).toBe(0);
    expect(buildAlerts(a, settings).map((x) => x.kind)).toEqual(["missing_stock"]);
  });

  it("says when there is no sales history", () => {
    const a = analyseInventory({ stock: [line({ sku: "A", available: 10 })], sales: [], settings });
    expect(a.skus[0].status).toBe("no_sales_data");
    expect(a.summary.salesDays).toBe(0);
  });

  it("plans what to send to Amazon FBA from the warehouse", () => {
    const stock = [line({ sku: "A", source: "amazon", available: 10 }), line({ sku: "A", source: "warehouse", available: 400 })];
    const a = analyseInventory({ stock, sales: dailySales("A", "amazon", 3, 60), settings });
    const plan = a.skus[0].marketplacePlans[0];
    expect(plan.place).toBe("amazon");
    expect(plan.status).toBe("low");
    // Keep 3/day for 10 transfer + 30 cover days = 120, minus the 10 there.
    expect(plan.sendUnits).toBe(110);
    expect(plan.shortUnits).toBe(0);
    const alerts = buildAlerts(a, settings);
    expect(alerts.some((x) => x.kind === "send_to_marketplace" && x.message.includes("Send 110 units"))).toBe(true);
  });

  it("doesn't move FBM SKUs that have no FBA stock", () => {
    const stock = [line({ sku: "A", source: "warehouse", available: 400 }), line({ sku: "B", source: "amazon", available: 50 })];
    const a = analyseInventory({ stock, sales: dailySales("A", "amazon", 3, 60), settings });
    expect(a.skus.find((s) => s.sku === "A")!.marketplacePlans).toEqual([]);
  });

  it("caps the send at what the warehouse has", () => {
    const stock = [line({ sku: "A", source: "amazon", available: 0 }), line({ sku: "A", source: "warehouse", available: 30 })];
    const plan = analyseInventory({ stock, sales: dailySales("A", "amazon", 3, 60), settings }).skus[0].marketplacePlans[0];
    expect(plan.status).toBe("out_of_stock");
    expect(plan.sendUnits).toBe(30);
    expect(plan.shortUnits).toBe(90);
  });

  it("reconciles counts, missing stock and the catalogue", () => {
    const stock = [line({ sku: "A", available: 18, book_qty: 20, counted_qty: 18, unit_cost: 100 }), line({ sku: "X", available: 5 })];
    const a = analyseInventory({ stock, sales: dailySales("B", "flipkart", 1, 30), settings, catalogueSkus: new Set(["A", "B"]) });
    expect(a.reconciliation.countDifferences).toEqual([{ sku: "A", location: null, book: 20, counted: 18, difference: -2, value: -200 }]);
    expect(a.reconciliation.sellingWithoutStock).toEqual(["B"]);
    expect(a.reconciliation.notInCatalogue).toEqual(["X"]);
  });

  it("values stock with the pricing cost when the sheet has none", () => {
    const a = analyseInventory({ stock: [line({ sku: "A", available: 10 })], sales: [], settings, pricingCosts: new Map([["A", 250]]) });
    expect(a.skus[0].stockValue).toBe(2500);
    expect(a.summary.stockValue).toBe(2500);
  });
});

describe("reading sheets", () => {
  it("reads an Amazon FBA inventory report and adds up inbound columns", () => {
    const grid = [
      ["sku", "fnsku", "product-name", "afn-fulfillable-quantity", "afn-inbound-working-quantity", "afn-inbound-shipped-quantity", "afn-unsellable-quantity"],
      ["sn-1", "X0", "Bottle", "40", "5", "10", "2"],
    ];
    const sheet = readStockSheet(grid);
    expect(sheet.problems).toEqual([]);
    expect(sheet.lines[0]).toMatchObject({ sku: "SN-1", name: "Bottle", available: 40, inbound: 15, unsellable: 2 });
    expect(guessFileKind(grid, "report.csv")).toMatchObject({ kind: "stock", source: "amazon" });
  });

  it("reads an inventory-age report and merges 181-270 and 271-365", () => {
    const grid = [
      ["snapshot-date", "sku", "available", "inv-age-0-to-90-days", "inv-age-91-to-180-days", "inv-age-181-to-270-days", "inv-age-271-to-365-days", "inv-age-365-plus-days"],
      ["2026-12-10", "A", "100", "50", "20", "10", "15", "5"],
    ];
    const sheet = readStockSheet(grid);
    expect(sheet.asOf).toBe("2026-12-10");
    expect(sheet.lines[0]).toMatchObject({ age_0_90: 50, age_91_180: 20, age_181_365: 25, age_365_plus: 5 });
  });

  it("reads a warehouse sheet with counts and skips bad rows", () => {
    const grid = [
      ["SKU", "Location", "System qty", "Counted qty", "Received date", "Unit cost"],
      ["A", "Rack 1", "20", "18", "15/09/2026", "₹350"],
      ["B", "Rack 2", "abc", "4", "", ""],
      ["", "Rack 3", "1", "1", "", ""],
    ];
    const sheet = readStockSheet(grid);
    expect(sheet.lines).toHaveLength(1);
    expect(sheet.lines[0]).toMatchObject({ sku: "A", available: 18, book_qty: 20, counted_qty: 18, received_on: "2026-09-15", unit_cost: 350 });
    expect(sheet.problems).toHaveLength(2);
    expect(sheet.found.counts).toBe(true);
  });

  it("reads orders, adds them up per day and drops cancelled ones", () => {
    const grid = [
      ["Order Date", "SKU", "Quantity", "Channel", "Order Status"],
      ["2026-12-01T10:00:00+05:30", "a", "2", "Amazon.in", "Shipped"],
      ["2026-12-01", "A", "1", "Amazon", "Delivered"],
      ["2026-12-01", "A", "3", "Flipkart", "Cancelled"],
      ["02/12/2026", "A", "1", "Shopify", ""],
    ];
    const sheet = readSalesSheet(grid, "other");
    expect(sheet.skipped.cancelled).toBe(1);
    expect(sheet.lines).toEqual([
      { sku: "A", channel: "amazon", sold_on: "2026-12-01", units: 3 },
      { sku: "A", channel: "website", sold_on: "2026-12-02", units: 1 },
    ]);
    expect(guessFileKind(grid).kind).toBe("sales");
  });

  it("drops sales older than 180 days before the newest date", () => {
    const grid = [
      ["Date", "SKU", "Units"],
      ["2026-12-10", "A", "1"],
      ["2026-01-01", "A", "1"],
    ];
    const sheet = readSalesSheet(grid, "amazon");
    expect(sheet.lines).toHaveLength(1);
    expect(sheet.skipped.old).toBe(1);
  });
});
