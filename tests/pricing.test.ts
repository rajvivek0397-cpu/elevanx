import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRICING_SETTINGS,
  billableWeight,
  breakdownAt,
  candidatePrices,
  competitorStats,
  normaliseSettings,
  parseDimensionsCm,
  parseWeightKg,
  positionOf,
  priceSku,
  recommendPrice,
  shippingFeeFor,
  summarisePricing,
} from "@/lib/domain/pricing";
import { dateFrom, marketplaceFrom, readPricingSheet } from "@/lib/domain/pricing-sheet";

const S = DEFAULT_PRICING_SETTINGS;
const lunchBox = {
  sku: "SAMPLE-ST-001",
  name: "Steel lunch box",
  category: "Kitchen Storage",
  mrp: 1299,
  sellingPrice: 899,
  gstRate: 18,
  weight: "650 g",
  dimensions: "22 x 12 x 15 cm",
};

describe("weights", () => {
  it("parses weights with and without units", () => {
    expect(parseWeightKg("650 g")).toBeCloseTo(0.65);
    expect(parseWeightKg("1.2 kg")).toBeCloseTo(1.2);
    expect(parseWeightKg("500gm")).toBeCloseTo(0.5);
    expect(parseWeightKg("420")).toBeCloseTo(0.42);
    expect(parseWeightKg("2")).toBe(2);
    expect(parseWeightKg("N/A")).toBeNull();
  });
  it("parses dimensions and picks the billable weight", () => {
    expect(parseDimensionsCm("22 x 12 x 15 cm")).toEqual([22, 12, 15]);
    expect(parseDimensionsCm("220 x 120 x 150 mm")).toEqual([22, 12, 15]);
    // 22*12*15/5000 = 0.792 kg volumetric beats 0.65 kg actual
    expect(billableWeight("650 g", "22 x 12 x 15 cm")).toEqual({ kg: 0.792, basis: "volumetric" });
    expect(billableWeight("1 kg", "10x10x10")).toEqual({ kg: 1, basis: "actual" });
    expect(billableWeight(undefined, undefined)).toEqual({ kg: 0.5, basis: "assumed" });
  });
  it("charges shipping per 500 g block", () => {
    expect(shippingFeeFor(S.amazon, "national", 0.4)).toBe(72);
    expect(shippingFeeFor(S.amazon, "national", 0.5)).toBe(72);
    expect(shippingFeeFor(S.amazon, "national", 0.792)).toBe(72 + 27);
    expect(shippingFeeFor(S.amazon, "regional", 3.5)).toBe(51 + 6 * 17);
  });
});

describe("breakdown", () => {
  it("works out GST, fees and profit for the Steelnest lunch box on Amazon", () => {
    const b = breakdownAt(899, lunchBox, { unitCost: 350, packagingCost: 20, otherCost: 0 }, 0.792, "amazon", S);
    expect(b.priceExGst).toBeCloseTo(761.86, 2);
    expect(b.outputGst).toBeCloseTo(137.14, 2);
    expect(b.commission).toBe(0); // under the ₹1,000 commission-free limit
    expect(b.fixedFee).toBe(35);
    expect(b.shippingFee).toBe(99);
    expect(b.fees).toBe(134);
    expect(b.feeGst).toBeCloseTo(24.12, 2);
    expect(b.profit).toBeCloseTo(761.86 - 134 - 370, 1);
    expect(b.marginPct).toBeCloseTo((b.profit / 899) * 100, 0);
  });
  it("applies commission to the whole price above the free limit", () => {
    const b = breakdownAt(1099, lunchBox, { unitCost: 350, packagingCost: 0, otherCost: 0 }, 0.5, "amazon", S);
    expect(b.commissionPct).toBe(15);
    expect(b.commission).toBeCloseTo(164.85, 2);
  });
  it("uses a category rate when the category matches", () => {
    const s = normaliseSettings({ ...S, flipkart: { ...S.flipkart, categoryRates: [{ keyword: "kitchen", pct: 9 }] } });
    const b = breakdownAt(1499, lunchBox, { unitCost: 0, packagingCost: 0, otherCost: 0 }, 0.5, "flipkart", s);
    expect(b.commissionPct).toBe(9);
    expect(b.collectionFee).toBeCloseTo(29.98, 2);
  });
  it("counts GST on fees as a cost only when it can't be claimed back", () => {
    const costs = { unitCost: 300, packagingCost: 0, otherCost: 0 };
    const claimed = breakdownAt(899, lunchBox, costs, 0.5, "amazon", S);
    const notClaimed = breakdownAt(899, lunchBox, costs, 0.5, "amazon", { ...S, feeGstClaimable: false });
    expect(claimed.profit - notClaimed.profit).toBeCloseTo(claimed.feeGst, 1);
  });
});

describe("competitors and positioning", () => {
  const prices = [
    { marketplace: "amazon" as const, competitor: "A", price: 799 },
    { marketplace: "amazon" as const, competitor: "B", price: 949 },
    { marketplace: "amazon" as const, competitor: "C", price: 1099 },
    { marketplace: "flipkart" as const, competitor: "D", price: 699 },
  ];
  it("uses same-marketplace prices, else all", () => {
    expect(competitorStats(prices, "amazon")).toEqual({ count: 3, min: 799, median: 949, max: 1099, scope: "marketplace" });
    expect(competitorStats(prices.filter((p) => p.marketplace === "amazon"), "flipkart")?.scope).toBe("all");
    expect(competitorStats([], "amazon")).toBeNull();
  });
  it("places a price against the market", () => {
    const st = competitorStats(prices, "amazon")!;
    expect(positionOf(699, st)).toBe("cheapest");
    expect(positionOf(899, st)).toBe("below_median");
    expect(positionOf(959, st)).toBe("at_median");
    expect(positionOf(999, st)).toBe("above_median");
    expect(positionOf(1199, st)).toBe("most_expensive");
  });
});

describe("recommended price", () => {
  const margin = (cost: number) => (p: number) => {
    const profit = p / 1.18 - cost;
    return { profit, marginPct: (profit / p) * 100 };
  };
  it("lists shopper-friendly prices", () => {
    expect(candidatePrices(1100).slice(0, 3)).toEqual([9, 19, 29]);
    expect(candidatePrices(1100).slice(-2)).toEqual([1049, 1099]);
  });
  it("asks for a cost first", () => {
    expect(recommendPrice({ current: 899, mrp: 1299, hasCost: false, stats: null, targetMarginPct: 20, marginAt: margin(0) }).status).toBe("no_cost");
  });
  it("keeps the current price when it meets the target and there is no market data", () => {
    const r = recommendPrice({ current: 899, mrp: 1299, hasCost: true, stats: null, targetMarginPct: 20, marginAt: margin(400) });
    expect(r).toMatchObject({ status: "meets_target", price: 899, action: "keep" });
  });
  it("prices just under the market median while keeping the target", () => {
    const stats = { count: 3, min: 799, median: 949, max: 1099, scope: "marketplace" as const };
    const r = recommendPrice({ current: 799, mrp: 1299, hasCost: true, stats, targetMarginPct: 20, marginAt: margin(400) });
    expect(r.status).toBe("meets_target_market");
    expect(r.price).toBe(949);
    expect(r.action).toBe("raise");
  });
  it("flags when the target needs a price above the market", () => {
    const stats = { count: 2, min: 500, median: 550, max: 600, scope: "marketplace" as const };
    const r = recommendPrice({ current: 599, mrp: 1299, hasCost: true, stats, targetMarginPct: 20, marginAt: margin(500) });
    expect(r.status).toBe("above_market");
    expect(r.price).toBeGreaterThan(550);
  });
  it("says when the target can't be reached within MRP", () => {
    const r = recommendPrice({ current: 599, mrp: 699, hasCost: true, stats: null, targetMarginPct: 20, marginAt: margin(650) });
    expect(r.status).toBe("unreachable");
    expect(r.price).toBeNull();
  });
});

describe("priceSku", () => {
  it("flags missing data and the commission cliff", () => {
    const kadai = { sku: "SAMPLE-ST-003", name: "STEEL KADAI BEST SALE", category: "Cookware", mrp: 1499, sellingPrice: 1099, gstRate: 18 };
    const r = priceSku(kadai, { unitCost: 450, packagingCost: 25, otherCost: 0 }, [], S);
    expect(r.flags.some((f) => f.includes("weight"))).toBe(true);
    expect(r.channels.amazon.notes.some((n) => n.includes("₹999"))).toBe(true);
    const noCost = priceSku({ ...kadai, gstRate: undefined }, null, [], S);
    expect(noCost.flags.some((f) => f.includes("Unit cost"))).toBe(true);
    expect(noCost.flags.some((f) => f.includes("18% assumed"))).toBe(true);
    expect(noCost.channels.amazon.current).toBeNull();
    const summary = summarisePricing([r, noCost], S);
    expect(summary).toMatchObject({ skuCount: 2, withCost: 1, withCompetitors: 0 });
  });
});

describe("settings", () => {
  it("fills gaps and bad values with defaults", () => {
    const s = normaliseSettings({ targetMarginPct: "abc", zone: "moon", amazon: { defaultCommissionPct: 200, fixedFees: [{ upTo: 500, fee: 10 }] } });
    expect(s.targetMarginPct).toBe(S.targetMarginPct);
    expect(s.zone).toBe("national");
    expect(s.amazon.defaultCommissionPct).toBe(100);
    expect(s.amazon.fixedFees).toEqual([{ upTo: 500, fee: 10 }, { upTo: null, fee: 10 }]);
    expect(s.amazon.checked).toBe(false);
  });
});

describe("pricing sheet", () => {
  it("reads costs and competitor prices from one sheet", () => {
    const sheet = readPricingSheet([
      ["Pricing sheet for Steelnest"],
      ["SKU", "Unit cost", "Packaging", "Marketplace", "Competitor", "Competitor product", "Price", "Link", "Date"],
      ["sample-st-001", "₹350", "20", "Amazon.in", "Milton", "Milton steel tiffin", "849", "https://amazon.in/dp/x", "01/12/2026"],
      ["SAMPLE-ST-001", "", "", "Flipkart", "Cello", "", "799", "not a link", ""],
      ["SAMPLE-ST-002", "260", "", "", "", "", "", "", ""],
      ["SAMPLE-ST-003", "", "", "amazon", "Prestige", "", "abc", "", ""],
      ["", "100", "", "", "", "", "", "", ""],
    ]);
    expect(sheet.found).toEqual({ costs: true, competitors: true });
    expect(sheet.costs).toEqual([
      { sku: "SAMPLE-ST-001", unit_cost: 350, packaging_cost: 20, other_cost: 0 },
      { sku: "SAMPLE-ST-002", unit_cost: 260, packaging_cost: 0, other_cost: 0 },
    ]);
    expect(sheet.competitors).toHaveLength(2);
    expect(sheet.competitors[0]).toMatchObject({ sku: "SAMPLE-ST-001", marketplace: "amazon", competitor: "Milton", price: 849, observed_on: "2026-12-01" });
    expect(sheet.competitors[1]).toMatchObject({ marketplace: "flipkart", url: null, product: null });
    expect(sheet.problems).toEqual(["Line 6: competitor price must be a number above 0.", "Line 7: no SKU."]);
  });
  it("explains a sheet without a SKU column", () => {
    expect(readPricingSheet([["Name", "Price"]]).problems[0]).toMatch(/SKU/);
  });
  it("normalises marketplaces and dates", () => {
    expect(marketplaceFrom("AMZN")).toBe("amazon");
    expect(marketplaceFrom("own website")).toBe("website");
    expect(marketplaceFrom("Meesho")).toBe("other");
    expect(dateFrom("2026-1-5")).toBe("2026-01-05");
    expect(dateFrom("yesterday")).toBeNull();
  });
});
