import { readFileSync } from "node:fs";
import { join } from "node:path";
import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { guessReport, readSalesReportSheet, MAX_DAILY_LINES } from "@/lib/domain/marketplace-report";
import { analysePerformance, coveredDays, healthAlerts, type HealthCheck, type PerfDailyLine, type PerfSalesLine, type PerfUpload } from "@/lib/domain/marketplace-performance";
import { importSalesReportSchema } from "@/lib/validation/marketplace-report";
import { healthCheckSchema } from "@/lib/validation/marketplace-performance";
import { rateBrand, type BrandSnapshot } from "@/lib/domain/brand-overview";

const fixture = (name: string) => Papa.parse<unknown[]>(readFileSync(join(__dirname, "fixtures", name), "utf8"), { skipEmptyLines: "greedy" }).data;

/** Reads sample files the way the uploader does, and builds the analysis input the service would load. */
function steelnest(files: { name: string; marketplace: "amazon" | "flipkart"; period?: [string, string] }[], health: HealthCheck[] = []) {
  const uploads: PerfUpload[] = [];
  const lines: PerfSalesLine[] = [];
  const daily: PerfDailyLine[] = [];
  files.forEach((f, i) => {
    const sheet = readSalesReportSheet(fixture(f.name));
    const id = `u${i}`;
    const [from, to] = sheet.periodStart ? [sheet.periodStart, sheet.periodEnd!] : f.period!;
    uploads.push({ id, marketplace: f.marketplace, file_name: f.name, period_start: from, period_end: to, daily_rows: sheet.daily.length });
    lines.push(...sheet.lines.map((l) => ({ upload_id: id, sku: l.sku, title: l.title, units: l.units, revenue: l.revenue, sessions: l.sessions, buy_box_pct: l.buy_box_pct })));
    daily.push(...sheet.daily.map((d) => ({ ...d, marketplace: f.marketplace })));
  });
  return analysePerformance({ uploads, lines, daily, health });
}

const ALL = [
  { name: "steelnest-sample-amazon-orders-90-days.csv", marketplace: "amazon" as const },
  { name: "steelnest-sample-flipkart-orders-90-days.csv", marketplace: "flipkart" as const },
  { name: "steelnest-sample-amazon-business-report-october.csv", marketplace: "amazon" as const, period: ["2026-10-01", "2026-10-31"] as [string, string] },
  { name: "steelnest-sample-amazon-business-report-november.csv", marketplace: "amazon" as const, period: ["2026-11-01", "2026-11-30"] as [string, string] },
];

describe("reading order files day by day", () => {
  it("recognises the new Steelnest sample files", () => {
    expect(guessReport(fixture("steelnest-sample-amazon-orders-90-days.csv"), "steelnest-sample-amazon-orders-90-days.csv")).toEqual({ marketplace: "amazon", kind: "sales" });
    expect(guessReport(fixture("steelnest-sample-flipkart-orders-90-days.csv"), "orders.csv")).toEqual({ marketplace: "flipkart", kind: "sales" });
    expect(guessReport(fixture("steelnest-sample-amazon-business-report-november.csv"), "BusinessReport.csv")).toEqual({ marketplace: "amazon", kind: "sales" });
  });

  it("keeps one line per SKU per day, with cancelled and returned units counted apart from sales", () => {
    const sheet = readSalesReportSheet(fixture("steelnest-sample-amazon-orders-90-days.csv"));
    expect(sheet.periodStart).toBe("2026-09-12");
    expect(sheet.periodEnd).toBe("2026-12-10");
    expect(sheet.skipped.cancelled).toBeGreaterThan(0);
    expect(sheet.skipped.returned).toBeGreaterThan(0);
    const keys = new Set(sheet.daily.map((d) => `${d.sku}|${d.day}`));
    expect(keys.size).toBe(sheet.daily.length);
    // Daily sales add up to the per-SKU totals the audit uses.
    const units = sheet.daily.reduce((s, d) => s + d.units, 0);
    expect(units).toBe(sheet.lines.reduce((s, l) => s + l.units, 0));
    expect(sheet.daily.reduce((s, d) => s + d.cancelled_units, 0)).toBe(sheet.skipped.cancelled);
    expect(sheet.daily.reduce((s, d) => s + d.returned_units, 0)).toBe(sheet.skipped.returned);
    // And they pass the server's checks.
    const parsed = importSalesReportSchema.safeParse({ brand_id: "00000000-0000-4000-8000-000000000001", marketplace: "amazon", file_name: "x.csv", period_start: sheet.periodStart, period_end: sheet.periodEnd, lines: sheet.lines, daily: sheet.daily });
    expect(parsed.success).toBe(true);
  });

  it("has no day lines for a report without order dates", () => {
    const sheet = readSalesReportSheet(fixture("steelnest-sample-amazon-business-report-november.csv"));
    expect(sheet.daily).toEqual([]);
    expect(sheet.lines.find((l) => l.sku === "SAMPLE-ST-002")?.buy_box_pct).toBe(71);
  });

  it("adds a huge file up by week instead of failing", () => {
    const header = ["Order Date", "SKU", "Quantity", "Order Status"];
    const rows: unknown[][] = [header];
    for (let s = 0; s < 400; s++) for (let d = 0; d < 160; d++) rows.push([new Date(Date.UTC(2026, 6, 1 + d)).toISOString().slice(0, 10), `SKU-${s}`, 1, "Delivered"]);
    const sheet = readSalesReportSheet(rows);
    expect(sheet.dailyByWeek).toBe(true);
    expect(sheet.daily.length).toBeLessThanOrEqual(MAX_DAILY_LINES);
    expect(new Date(`${sheet.daily[0].day}T00:00:00Z`).getUTCDay()).toBe(1);
    expect(sheet.daily.reduce((s, d) => s + d.units, 0)).toBe(400 * 160);
  });

  it("rejects day lines outside the report dates", () => {
    const r = importSalesReportSchema.safeParse({
      brand_id: "00000000-0000-4000-8000-000000000001",
      marketplace: "amazon",
      file_name: "x.csv",
      period_start: "2026-11-01",
      period_end: "2026-11-30",
      lines: [{ sku: "A", listing_id: null, title: null, units: 1, revenue: null, sessions: null, page_views: null, buy_box_pct: null }],
      daily: [{ sku: "A", day: "2026-12-05", units: 1, revenue: null, cancelled_units: 0, returned_units: 0 }],
    });
    expect(r.success).toBe(false);
  });
});

describe("analysePerformance with the Steelnest sample files", () => {
  const a = steelnest(ALL);
  const amazon = a.marketplaces.find((m) => m.marketplace === "amazon")!;
  const flipkart = a.marketplaces.find((m) => m.marketplace === "flipkart")!;
  const sku = (m: string, s: string) => a.skus.find((x) => x.marketplace === m && x.sku === s)!;

  it("compares the last 30 days with the 30 before, from the order files", () => {
    expect(amazon.source).toBe("orders");
    expect(amazon.current).toMatchObject({ from: "2026-11-11", to: "2026-12-10", days: 30 });
    expect(amazon.previous).toMatchObject({ from: "2026-10-12", to: "2026-11-10", days: 30 });
    expect(amazon.current!.monthlyRevenue).toBeGreaterThan(0);
    expect(amazon.revenueChangePct).not.toBeNull();
    expect(a.totals.asOf).toBe("2026-12-10");
    expect(a.totals.monthlyRevenue).toBeCloseTo((amazon.current!.monthlyRevenue ?? 0) + (flipkart.current!.monthlyRevenue ?? 0), 0);
  });

  it("finds the stories in the sample: bottle falling, lunch box growing, copper jug stopped, masala box returns", () => {
    expect(sku("amazon", "SAMPLE-ST-002").trend).toBe("declining");
    expect(sku("amazon", "SAMPLE-ST-002").flags).toContain("buy_box_drop");
    expect(sku("amazon", "SAMPLE-ST-002").flags).toContain("conversion_drop");
    expect(sku("amazon", "SAMPLE-ST-001").trend).toBe("growing");
    expect(sku("amazon", "SAMPLE-ST-005").trend).toBe("stopped");
    expect(sku("amazon", "SAMPLE-ST-004").flags).toContain("high_returns");
    expect(sku("flipkart", "SAMPLE-ST-008").trend).toBe("declining");
    // Biggest rupee change first.
    const changes = a.skus.map((s) => Math.abs(s.revenueChange ?? 0));
    expect(changes).toEqual([...changes].sort((x, y) => y - x));
  });

  it("takes sessions, conversion and buy box from the two business reports", () => {
    expect(amazon.traffic.current).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(amazon.traffic.previous).toMatchObject({ from: "2026-10-01", to: "2026-10-31" });
    expect(amazon.buyBoxChangePts).toBeLessThan(0);
    expect(flipkart.traffic.current).toBeNull();
  });

  it("draws a weekly trend, marking part weeks", () => {
    expect(amazon.trendBy).toBe("week");
    expect(amazon.trend.length).toBe(12);
    expect(amazon.trend.at(-1)!.partial).toBe(true); // Mon 7 Dec to Thu 10 Dec
    expect(amazon.trend.slice(1, -1).every((w) => !w.partial)).toBe(true);
  });

  it("asks for an account health check when there is none", () => {
    expect(a.health).toEqual([]);
    expect(a.notes.some((n) => /account health check/.test(n))).toBe(true);
  });
});

describe("with only report totals", () => {
  it("compares the two business reports when there are no order dates", () => {
    const a = steelnest(ALL.slice(2));
    const amazon = a.marketplaces[0];
    expect(amazon.source).toBe("reports");
    expect(amazon.current).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(amazon.previous).toMatchObject({ from: "2026-10-01", to: "2026-10-31" });
    expect(amazon.current!.cancelRatePct).toBeNull();
    expect(amazon.trendBy).toBe("report");
    expect(a.notes.some((n) => /orders report/.test(n))).toBe(true);
  });

  it("has no earlier period with a single report", () => {
    const a = steelnest(ALL.slice(3));
    expect(a.marketplaces[0].previous).toBeNull();
    expect(a.totals.revenueChangePct).toBeNull();
    expect(a.skus.every((s) => s.trend === "no_history")).toBe(true);
  });

  it("is empty with no uploads", () => {
    const a = steelnest([]);
    expect(a.marketplaces).toEqual([]);
    expect(a.totals.monthlyRevenue).toBeNull();
  });
});

describe("account health", () => {
  const check = (o: Partial<HealthCheck>): HealthCheck => ({
    id: "h",
    marketplace: "amazon",
    checked_on: "2026-12-10",
    seller_rating: null,
    product_rating: null,
    ratings_count: null,
    order_defect_pct: null,
    cancellation_pct: null,
    late_dispatch_pct: null,
    account_health_score: null,
    note: null,
    ...o,
  });

  it("flags metrics past the marketplace limits", () => {
    const alerts = healthAlerts(check({ order_defect_pct: 1.4, cancellation_pct: 2, late_dispatch_pct: 1, account_health_score: 180, product_rating: 3.8 }));
    expect(alerts.map((x) => [x.metric, x.level])).toEqual([
      ["Order defect rate", "attention"],
      ["Cancellation rate", "watch"],
      ["Account Health Rating", "attention"],
      ["Average product rating", "watch"],
    ]);
    expect(healthAlerts(check({ order_defect_pct: 0.3, seller_rating: 4.6, account_health_score: 260 }))).toEqual([]);
  });

  it("uses the newest check and keeps the one before for comparison", () => {
    const a = steelnest([], [check({ id: "old", checked_on: "2026-11-01", seller_rating: 4.5 }), check({ id: "new", checked_on: "2026-12-01", seller_rating: 4.2 })]);
    expect(a.health[0].latest.id).toBe("new");
    expect(a.health[0].previous?.id).toBe("old");
  });

  it("validates the typed-in form", () => {
    const base = { brand_id: "00000000-0000-4000-8000-000000000001", marketplace: "amazon", checked_on: "2026-12-10" };
    expect(healthCheckSchema.safeParse({ ...base, seller_rating: "4.3", order_defect_pct: "" }).data).toMatchObject({ seller_rating: 4.3, order_defect_pct: null });
    expect(healthCheckSchema.safeParse({ ...base }).success).toBe(false);
    expect(healthCheckSchema.safeParse({ ...base, seller_rating: "6" }).success).toBe(false);
    expect(healthCheckSchema.safeParse({ ...base, account_health_score: "250.5" }).success).toBe(false);
  });
});

describe("helpers and the dashboard", () => {
  it("counts covered days across uploads", () => {
    expect(coveredDays("2026-11-01", "2026-11-30", [{ start: "2026-10-15", end: "2026-11-10" }, { start: "2026-11-20", end: "2026-12-31" }])).toBe(21);
  });

  it("rates falling sales and account health on the dashboard", () => {
    const empty = { state: "empty" } as const;
    const b: BrandSnapshot = {
      id: "b1",
      name: "Steelnest",
      category: "Kitchen",
      audit: empty,
      leakage: empty,
      stock: empty,
      ads: empty,
      pricing: empty,
      performance: {
        state: "ok",
        data: { monthlyRevenue: 300000, revenueChangePct: -24, decliningSkus: 3, returnRatePct: 9, healthAlerts: [{ level: "attention", text: "Amazon order defect rate is 1.4%, should be under 1%" }] },
      },
    };
    const r = rateBrand(b);
    expect(r.level).toBe("attention");
    expect(r.findings.map((f) => [f.area, f.level, f.href])).toEqual([
      ["performance", "attention", "/performance/b1"],
      ["performance", "attention", "/performance/b1"],
      ["performance", "watch", "/performance/b1"],
    ]);
  });
});
