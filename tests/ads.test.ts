import { describe, expect, it } from "vitest";
import { analyseAds, DEFAULT_ADS_SETTINGS, isProductTarget, metricsOf, normaliseAdsSettings, termAction, verdict, type AdLine } from "@/lib/domain/ads";
import { adDate, guessAdsFile, readAdsSheet } from "@/lib/domain/ads-sheet";
import { importAdsSchema, toAdLineTuple } from "@/lib/validation/ads";

const S = DEFAULT_ADS_SETTINGS; // target ACoS 30%, negate after 15 clicks or ₹300, scale with 3+ orders

const line = (over: Partial<AdLine>): AdLine => ({
  marketplace: "amazon",
  report_type: "search_term",
  campaign: "C1",
  ad_group: "G1",
  sku: null,
  product_name: null,
  search_term: null,
  targeting: null,
  match_type: null,
  impressions: 1000,
  clicks: 10,
  spend: 100,
  orders: 1,
  sales: 500,
  ...over,
});

describe("metrics", () => {
  it("works out ACoS, ROAS, CTR, CPC and conversion", () => {
    const m = metricsOf({ impressions: 10000, clicks: 200, spend: 1500, orders: 10, sales: 6000 });
    expect(m).toMatchObject({ acosPct: 25, roas: 4, ctrPct: 2, cpc: 7.5, cvrPct: 5 });
  });
  it("leaves ratios empty instead of dividing by zero", () => {
    expect(metricsOf({ impressions: 0, clicks: 0, spend: 0, orders: 0, sales: 0 })).toMatchObject({ acosPct: null, roas: null, ctrPct: null, cpc: null, cvrPct: null });
  });
});

describe("verdicts", () => {
  it("sorts campaigns and SKUs", () => {
    expect(verdict(metricsOf({ impressions: 1, clicks: 40, spend: 400, orders: 0, sales: 0 }), S)).toBe("wasting");
    expect(verdict(metricsOf({ impressions: 1, clicks: 4, spend: 40, orders: 0, sales: 0 }), S)).toBe("low_data");
    expect(verdict(metricsOf({ impressions: 1, clicks: 40, spend: 400, orders: 2, sales: 1000 }), S)).toBe("over_target");
    expect(verdict(metricsOf({ impressions: 1, clicks: 40, spend: 200, orders: 3, sales: 1000 }), S)).toBe("scale");
    expect(verdict(metricsOf({ impressions: 1, clicks: 40, spend: 250, orders: 3, sales: 1000 }), S)).toBe("on_target");
  });
  it("suggests what to do with a search term", () => {
    const m = (clicks: number, spend: number, orders: number, sales: number) => metricsOf({ impressions: 1000, clicks, spend, orders, sales });
    expect(termAction(m(15, 100, 0, 0), null, "plastic tiffin", S)).toBe("negate");
    expect(termAction(m(5, 300, 0, 0), null, "plastic tiffin", S)).toBe("negate");
    expect(termAction(m(5, 50, 0, 0), null, "plastic tiffin", S)).toBe("watch");
    expect(termAction(m(20, 400, 1, 800), "broad", "gym bottle", S)).toBe("reduce_bid");
    expect(termAction(m(50, 200, 4, 2000), "broad", "steel lunch box", S)).toBe("harvest");
    expect(termAction(m(50, 200, 4, 2000), "exact", "steel lunch box", S)).toBe("scale");
    expect(termAction(m(50, 200, 4, 2000), "-", "b0abcd1234", S)).toBe("scale");
    expect(termAction(m(50, 280, 4, 1000), "exact", "steel lunch box", S)).toBe("keep");
  });
  it("recognises ASIN and FSN targets", () => {
    expect(isProductTarget("B0ABCD1234")).toBe(true);
    expect(isProductTarget("LBXG9ZQ8YFHVZ8X1")).toBe(true);
    expect(isProductTarget("steel lunch box")).toBe(false);
    expect(isProductTarget("stainlesssteelbox")).toBe(false);
  });
  it("clamps stored settings", () => {
    expect(normaliseAdsSettings({ targetAcosPct: 999, negateMinClicks: 0, scaleMinOrders: 2.4 })).toMatchObject({ targetAcosPct: 200, negateMinClicks: 1, negateMinSpend: 300, scaleMinOrders: 2 });
    expect(normaliseAdsSettings(null)).toEqual(DEFAULT_ADS_SETTINGS);
  });
});

describe("analyseAds", () => {
  const terms = [
    line({ search_term: "steel lunch box", clicks: 100, spend: 800, orders: 10, sales: 8000, match_type: "broad" }),
    line({ search_term: "plastic tiffin", clicks: 30, spend: 240, orders: 0, sales: 0 }),
    line({ search_term: "gym bottle", campaign: "C2", clicks: 40, spend: 400, orders: 1, sales: 700 }),
  ];
  const products = [
    line({ report_type: "product", sku: "SN-1", clicks: 130, spend: 1040, orders: 10, sales: 8000 }),
    line({ report_type: "product", sku: "SN-2", campaign: "C2", clicks: 40, spend: 400, orders: 1, sales: 700 }),
  ];
  const totals = [line({ report_type: "total_sales", campaign: null, sku: "SN-1", spend: 0, sales: 40000 }), line({ report_type: "total_sales", campaign: null, sku: "SN-2", spend: 0, sales: 2800 })];
  const uploads = (types: AdLine["report_type"][]) => types.map((t) => ({ marketplace: "amazon" as const, report_type: t, period_start: "2026-11-01", period_end: "2026-11-30" }));

  it("takes headline numbers from one report per marketplace so spend isn't counted twice", () => {
    const a = analyseAds([...terms, ...products, ...totals], uploads(["search_term", "product", "total_sales"]), S);
    expect(a.marketplaces).toHaveLength(1);
    expect(a.marketplaces[0].source).toBe("product");
    expect(a.totals.spend).toBe(1440);
    expect(a.totals.sales).toBe(8700);
    expect(a.totals.totalSales).toBe(42800);
    expect(a.totals.tacosPct).toBe(3.4);
    expect(a.campaigns.map((c) => c.campaign)).toEqual(["C1", "C2"]);
  });

  it("counts wasted spend from search terms and lists them", () => {
    const a = analyseAds([...terms, ...products], uploads(["search_term", "product"]), S);
    expect(a.totals.wastedSpend).toBe(240);
    expect(a.terms.negate.map((t) => t.term)).toEqual(["plastic tiffin"]);
    expect(a.terms.reduceBid.map((t) => t.term)).toEqual(["gym bottle"]);
    expect(a.terms.scale.map((t) => [t.term, t.action])).toEqual([["steel lunch box", "harvest"]]);
    expect(a.notes.some((n) => n.includes("TACoS"))).toBe(true);
  });

  it("works out TACoS and the ads share per SKU", () => {
    const a = analyseAds([...products, ...totals], uploads(["product", "total_sales"]), S);
    const sn1 = a.skus.find((s) => s.sku === "SN-1")!;
    expect(sn1.tacosPct).toBe(2.6);
    expect(sn1.adSalesSharePct).toBe(20);
    expect(sn1.status).toBe("scale");
    expect(a.skus.find((s) => s.sku === "SN-2")!.status).toBe("over_target");
  });

  it("falls back to wasted campaigns without a search term report", () => {
    const a = analyseAds([line({ report_type: "campaign", campaign: "Dead", clicks: 50, spend: 600, orders: 0, sales: 0 }), line({ report_type: "campaign", campaign: "Live" })], uploads(["campaign"]), S);
    expect(a.totals.wastedSpend).toBe(600);
    expect(a.campaigns[0]).toMatchObject({ campaign: "Dead", status: "wasting" });
  });

  it("warns when ads and total sales cover different dates", () => {
    const a = analyseAds([...products, ...totals], [
      { marketplace: "amazon", report_type: "product", period_start: "2026-11-01", period_end: "2026-11-30" },
      { marketplace: "amazon", report_type: "total_sales", period_start: "2026-10-01", period_end: "2026-10-31" },
    ], S);
    expect(a.notes.some((n) => n.includes("different dates"))).toBe(true);
  });
});

describe("reading ad reports", () => {
  it("reads an Amazon search term report and skips the total row", () => {
    const grid = [
      ["Start Date", "End Date", "Campaign Name", "Ad Group Name", "Targeting", "Match Type", "Customer Search Term", "Impressions", "Clicks", "Spend", "7 Day Total Sales ", "Total Advertising Cost of Sales (ACOS) ", "7 Day Total Orders (#)"],
      ["Nov 01, 2026", "Nov 30, 2026", "SN Auto", "Auto", "close-match", "-", "Steel Lunch  Box", "1,200", "30", "₹225.50", "₹1,598.00", "14.11%", "2"],
      ["Nov 01, 2026", "Nov 30, 2026", "SN Auto", "Auto", "close-match", "-", "steel lunch box", "800", "10", "74.50", "0", "", "0"],
      ["Total", "", "", "", "", "", "", "2000", "40", "300", "1598", "", "2"],
    ];
    expect(guessAdsFile(grid, "Sponsored_Products_Search_term_report.xlsx")).toEqual({ marketplace: "amazon", reportType: "search_term" });
    const s = readAdsSheet(grid, "amazon", "search_term");
    expect(s.problems).toEqual([]);
    expect(s.skippedTotals).toBe(1);
    expect(s.periodStart).toBe("2026-11-01");
    expect(s.periodEnd).toBe("2026-11-30");
    expect(s.lines).toHaveLength(1);
    expect(s.lines[0]).toMatchObject({ search_term: "steel lunch box", impressions: 2000, clicks: 40, spend: 300, sales: 1598, orders: 2, targeting: "close-match" });
  });

  it("adds up Flipkart direct and indirect revenue and units", () => {
    const grid = [
      ["Campaign Name", "FSN ID", "SKU ID", "Views", "Clicks", "Ad Spend", "Direct Units Sold", "Indirect Units Sold", "Direct Revenue", "Indirect Revenue"],
      ["Lunch PLA", "LBXG9ZQ8YFHVZ8X1", "sn-1", "21000", "310", "1302", "22", "5", "16918", "3845"],
    ];
    expect(guessAdsFile(grid, "report.csv")).toEqual({ marketplace: "flipkart", reportType: "product" });
    const s = readAdsSheet(grid, "flipkart", "product");
    expect(s.lines[0]).toMatchObject({ sku: "SN-1", impressions: 21000, orders: 27, sales: 20763 });
  });

  it("reads a Business Report as total sales", () => {
    const grid = [
      ["(Parent) ASIN", "(Child) ASIN", "Title", "SKU", "Units Ordered", "Ordered Product Sales", "Ordered Product Sales - B2B"],
      ["B0X", "B0X", "Lunch box", "SN-1", "217", "₹173,383.00", "₹1,000"],
    ];
    expect(guessAdsFile(grid, "BusinessReport-12-11-26.csv").reportType).toBe("total_sales");
    const s = readAdsSheet(grid, "amazon", "total_sales");
    expect(s.lines[0]).toMatchObject({ sku: "SN-1", sales: 173383, orders: 217, spend: 0 });
  });

  it("explains a file of the wrong type", () => {
    const grid = [["SKU", "Units Ordered", "Ordered Product Sales"], ["SN-1", "1", "100"]];
    expect(readAdsSheet(grid, "amazon", "search_term").problems[0]).toMatch(/Customer Search Term/);
    expect(readAdsSheet([["hello"]], "amazon", "campaign").problems[0]).toMatch(/headers/);
  });

  it("reports rows with bad numbers", () => {
    const grid = [["Campaign Name", "Spend", "Clicks"], ["C1", "abc", "1"], ["C2", "10", "1"]];
    const s = readAdsSheet(grid, "amazon", "campaign");
    expect(s.lines).toHaveLength(1);
    expect(s.problems[0]).toMatch(/Line 2: spend/);
  });

  it("parses report date styles", () => {
    expect(adDate("Dec 01, 2026")).toBe("2026-12-01");
    expect(adDate("01-Dec-2026")).toBe("2026-12-01");
    expect(adDate("01/12/2026")).toBe("2026-12-01");
    expect(adDate("soon")).toBeNull();
  });
});

describe("upload validation", () => {
  it("accepts parsed lines and refuses a backwards period", () => {
    const lines = [toAdLineTuple(line({ search_term: "x" }))];
    const base = { brand_id: "00000000-0000-4000-8000-000000000001", marketplace: "amazon", report_type: "search_term", file_name: "st.csv", lines };
    expect(importAdsSchema.safeParse({ ...base, period_start: "2026-11-01", period_end: "2026-11-30" }).success).toBe(true);
    expect(importAdsSchema.safeParse({ ...base, period_start: "2026-12-01", period_end: "2026-11-30" }).success).toBe(false);
    expect(importAdsSchema.safeParse({ ...base, period_start: null, period_end: null, marketplace: "meesho" }).success).toBe(false);
  });
});
