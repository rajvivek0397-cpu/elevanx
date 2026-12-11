import { readFileSync } from "node:fs";
import { join } from "node:path";
import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { guessReport, normaliseListingStatus, periodDays, readListingsSheet, readSalesReportSheet } from "@/lib/domain/marketplace-report";
import { analyseMarketplaceLeakage, type CatalogueItem } from "@/lib/domain/marketplace-leakage";
import { importSalesReportSchema } from "@/lib/validation/marketplace-report";
import { marketplaceLeakageSchema } from "@/lib/validation/marketplace-leakage";
import { auditReportSchema } from "@/lib/validation/audit-report";

const fixture = (name: string) => Papa.parse<unknown[]>(readFileSync(join(__dirname, "fixtures", name), "utf8"), { skipEmptyLines: "greedy" }).data;

const catalogue: CatalogueItem[] = [
  { sku: "SAMPLE-ST-001", name: "Lunch box", mrp: 1299, selling_price: 899 },
  { sku: "SAMPLE-ST-002", name: "Bottle", mrp: 999, selling_price: 649 },
  { sku: "SAMPLE-ST-003", name: "Kadai", mrp: 1499, selling_price: 1499 },
  { sku: "SAMPLE-ST-004", name: "Masala box", mrp: 899, selling_price: 599 },
  { sku: "SAMPLE-ST-005", name: "Copper jug", mrp: 2499, selling_price: 599 },
  { sku: "SAMPLE-ST-006", name: "Dosa tawa", mrp: 1199, selling_price: 1199 },
  { sku: "SAMPLE-ST-007", name: "Glass jars", mrp: 749, selling_price: 499 },
  { sku: "SAMPLE-ST-008", name: "Lunch box variant", mrp: 1299, selling_price: 849 },
  { sku: "SAMPLE-ST-009", name: "Pressure cooker", mrp: 2299, selling_price: 1699 },
  { sku: "SAMPLE-ST-010", name: "Chopping board", mrp: 549, selling_price: 499 },
];

describe("guessReport", () => {
  it("recognises the four Steelnest sample reports", () => {
    expect(guessReport(fixture("steelnest-sample-amazon-listings.csv"), "steelnest-sample-amazon-listings.csv")).toEqual({ marketplace: "amazon", kind: "listings" });
    expect(guessReport(fixture("steelnest-sample-amazon-business-report.csv"), "BusinessReport-11-12-26.csv")).toEqual({ marketplace: "amazon", kind: "sales" });
    expect(guessReport(fixture("steelnest-sample-flipkart-listings.csv"), "listings.csv")).toEqual({ marketplace: "flipkart", kind: "listings" });
    expect(guessReport(fixture("steelnest-sample-flipkart-orders.csv"), "orders.csv")).toEqual({ marketplace: "flipkart", kind: "sales" });
  });
});

describe("normaliseListingStatus", () => {
  it("maps marketplace words to our statuses", () => {
    expect(normaliseListingStatus("Active", null)).toBe("active");
    expect(normaliseListingStatus("Active", 0)).toBe("out_of_stock");
    expect(normaliseListingStatus("Inactive (Out of Stock)", 0)).toBe("out_of_stock");
    expect(normaliseListingStatus("Inactive", 5)).toBe("inactive");
    expect(normaliseListingStatus("Search Suppressed", null)).toBe("suppressed");
    expect(normaliseListingStatus("BLOCKED", null)).toBe("blocked");
    expect(normaliseListingStatus("READY_FOR_ACTIVATION", null)).toBe("incomplete");
    expect(normaliseListingStatus("", null)).toBe("active");
  });
});

describe("readListingsSheet", () => {
  it("reads the Amazon listings report", () => {
    const sheet = readListingsSheet(fixture("steelnest-sample-amazon-listings.csv"));
    expect(sheet.problems).toEqual([]);
    expect(sheet.lines).toHaveLength(9);
    const byStatus = Object.fromEntries(sheet.lines.map((l) => [l.sku, l.status]));
    expect(byStatus["SAMPLE-ST-002"]).toBe("out_of_stock");
    expect(byStatus["SAMPLE-ST-007"]).toBe("suppressed");
    expect(byStatus["SAMPLE-ST-008"]).toBe("incomplete");
    const st001 = sheet.lines.find((l) => l.sku === "SAMPLE-ST-001")!;
    expect(st001).toMatchObject({ listing_id: "B0SAMPLE001", price: 899, quantity: null, status: "active" });
  });

  it("reads the Flipkart listings export", () => {
    const sheet = readListingsSheet(fixture("steelnest-sample-flipkart-listings.csv"));
    expect(sheet.problems).toEqual([]);
    const st008 = sheet.lines.find((l) => l.sku === "SAMPLE-ST-008")!;
    expect(st008).toMatchObject({ listing_id: "SAMPLEFSN008", mrp: 1299, price: 849, quantity: 0, status: "out_of_stock" });
    expect(sheet.lines.find((l) => l.sku === "SAMPLE-ST-009")!.status).toBe("blocked");
    expect(sheet.lines.find((l) => l.sku === "SAMPLE-ST-007")!.status_detail).toContain("Image quality");
  });

  it("works from tab-separated text and needs a SKU or ASIN column", () => {
    const grid = [["seller-sku", "asin1", "price", "quantity", "status"], ["ab-1", "B01", "100", "", "Active"]];
    expect(readListingsSheet(grid).lines[0]).toMatchObject({ sku: "AB-1", price: 100, status: "active" });
    expect(readListingsSheet([["name", "price"], ["x", "1"]]).problems[0]).toMatch(/SKU/);
  });
});

describe("readSalesReportSheet", () => {
  it("reads the Amazon business report with rupee and percent cells", () => {
    const sheet = readSalesReportSheet(fixture("steelnest-sample-amazon-business-report.csv"));
    expect(sheet.problems).toEqual([]);
    expect(sheet.periodStart).toBeNull();
    expect(sheet.found).toMatchObject({ revenue: true, sessions: true, buyBox: true, dates: false });
    expect(sheet.lines.find((l) => l.sku === "SAMPLE-ST-001")).toMatchObject({ units: 270, revenue: 242730, sessions: 5400, buy_box_pct: 97 });
  });

  it("adds Flipkart orders up per SKU and leaves out cancelled and returned ones", () => {
    const sheet = readSalesReportSheet(fixture("steelnest-sample-flipkart-orders.csv"));
    expect(sheet.problems).toEqual([]);
    expect(sheet.periodStart).toBe("2026-11-11");
    expect(sheet.periodEnd).toBe("2026-12-10");
    expect(sheet.skipped.cancelled).toBeGreaterThan(0);
    const st001 = sheet.lines.find((l) => l.sku === "SAMPLE-ST-001")!;
    expect(st001.revenue).toBe(st001.units * 849);
    expect(sheet.lines.find((l) => l.sku === "SAMPLE-ST-009")).toBeUndefined();
  });
});

describe("analyseMarketplaceLeakage", () => {
  const amazonListings = readListingsSheet(fixture("steelnest-sample-amazon-listings.csv")).lines;
  const amazonSales = readSalesReportSheet(fixture("steelnest-sample-amazon-business-report.csv")).lines;
  const fkListings = readListingsSheet(fixture("steelnest-sample-flipkart-listings.csv")).lines;
  const fkOrders = readSalesReportSheet(fixture("steelnest-sample-flipkart-orders.csv"));

  const leakage = analyseMarketplaceLeakage(
    [
      { marketplace: "amazon", listings: { file: "a.csv", lines: amazonListings }, sales: { file: "b.csv", from: "2026-11-11", to: "2026-12-10", lines: amazonSales } },
      { marketplace: "flipkart", listings: { file: "c.csv", lines: fkListings }, sales: { file: "d.csv", from: fkOrders.periodStart!, to: fkOrders.periodEnd!, lines: fkOrders.lines } },
    ],
    catalogue,
  );
  const find = (kind: string, marketplace: string, sku: string) => leakage.items.find((i) => i.kind === kind && i.marketplace === marketplace && i.sku === sku);

  it("values an out of stock listing at its own 30-day sales", () => {
    expect(periodDays("2026-11-11", "2026-12-10")).toBe(30);
    expect(find("out_of_stock", "amazon", "SAMPLE-ST-002")).toMatchObject({ monthly_loss: 97350, estimated: false });
  });

  it("values a suppressed listing with no sales at the median selling SKU, as an estimate", () => {
    const item = find("not_buyable", "amazon", "SAMPLE-ST-007")!;
    expect(item.estimated).toBe(true);
    // Median of the seven selling SKUs' monthly sales on Amazon: ₹89,910 (the dosa tawa).
    expect(item.monthly_loss).toBe(89910);
  });

  it("estimates lost buy box sales and flags prices below the price list and above MRP", () => {
    // ₹1,13,940 at 62% buy box: 113940 × 38 / 62.
    expect(find("lost_buy_box", "amazon", "SAMPLE-ST-009")).toMatchObject({ monthly_loss: Math.round((113940 * 38) / 62), estimated: true });
    // Dosa tawa listed at ₹999 vs ₹1,199: ₹200 × 90 units.
    expect(find("below_price_list", "amazon", "SAMPLE-ST-006")).toMatchObject({ monthly_loss: 18000 });
    expect(find("above_mrp", "amazon", "SAMPLE-ST-003")).toMatchObject({ monthly_loss: null });
    expect(find("below_price_list", "flipkart", "SAMPLE-ST-001")?.monthly_loss).toBeGreaterThan(0);
  });

  it("lists catalogue SKUs missing from a marketplace and totals everything", () => {
    expect(find("not_listed", "amazon", "SAMPLE-ST-010")).toBeTruthy();
    expect(find("not_listed", "flipkart", "SAMPLE-ST-003")).toBeTruthy();
    const total = leakage.items.reduce((a, i) => a + (i.monthly_loss ?? 0), 0);
    expect(leakage.monthly_loss).toBe(total);
    expect(leakage.monthly_loss_measured + leakage.monthly_loss_estimated).toBe(total);
    expect(leakage.marketplaces.map((m) => m.marketplace)).toEqual(["amazon", "flipkart"]);
    // Biggest first.
    const values = leakage.items.map((i) => i.monthly_loss ?? -1);
    expect([...values].sort((a, b) => b - a)).toEqual(values);
  });

  it("fits the stored report schema", () => {
    expect(marketplaceLeakageSchema.safeParse(leakage).success).toBe(true);
    expect(auditReportSchema.shape.marketplace.safeParse(undefined).success).toBe(true);
  });

  it("counts problems without rupees when there is no sales report", () => {
    const only = analyseMarketplaceLeakage([{ marketplace: "amazon", listings: { file: "a.csv", lines: amazonListings }, sales: null }], catalogue);
    expect(only.monthly_loss).toBe(0);
    expect(only.items.find((i) => i.sku === "SAMPLE-ST-002")?.monthly_loss).toBeNull();
    expect(only.notes.join(" ")).toMatch(/No Amazon sales report/);
  });
});

describe("importSalesReportSchema", () => {
  const base = { brand_id: "6f1c2a8e-3b7d-4c55-9a1e-2d4f6b8c0a12", marketplace: "amazon", file_name: "r.csv", lines: [{ sku: "a", listing_id: null, title: null, units: 1, revenue: 10, sessions: null, page_views: null, buy_box_pct: null }] };
  it("checks the period", () => {
    expect(importSalesReportSchema.safeParse({ ...base, period_start: "2026-11-11", period_end: "2026-12-10" }).success).toBe(true);
    expect(importSalesReportSchema.safeParse({ ...base, period_start: "2026-12-11", period_end: "2026-12-10" }).success).toBe(false);
    expect(importSalesReportSchema.safeParse({ ...base, period_start: "2024-01-01", period_end: "2026-12-10" }).success).toBe(false);
  });
});
