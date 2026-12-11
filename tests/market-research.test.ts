import { readFileSync } from "node:fs";
import { join } from "node:path";
import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import {
  analyseMarket,
  brandKey,
  defaultMarketplaces,
  guessResearchFile,
  priceBand,
  readCompetitorSheet,
  readKeywordSheet,
  type ResearchBrief,
} from "@/lib/domain/market-research";
import { importResearchSchema, researchBriefSchema, toKeywordTuple, toListingTuple } from "@/lib/validation/market-research";

const fixture = (name: string) => Papa.parse<unknown[]>(readFileSync(join(__dirname, "fixtures", name), "utf8"), { skipEmptyLines: "greedy" }).data;
const LISTINGS = "steelnest-sample-amazon-competitor-listings.csv";
const TERMS = "steelnest-sample-amazon-search-terms.csv";

const brief: ResearchBrief = {
  focus: "steel lunch boxes and bottles",
  target_marketplaces: ["amazon", "flipkart"],
  price_min: 500,
  price_max: 1200,
  known_competitors: "UrbanTiffin, Kitchen Star",
  notes: null,
  web_research: false,
};

describe("reading research files", () => {
  it("recognises a Helium 10 style competitor export and a keyword file", () => {
    expect(guessResearchFile(fixture(LISTINGS), LISTINGS)).toEqual({ kind: "competitors", marketplace: "amazon" });
    expect(guessResearchFile(fixture(TERMS), "flipkart-keywords.csv")).toEqual({ kind: "keywords", marketplace: "flipkart" });
  });

  it("reads competitor listings with ratings written as text", () => {
    const s = readCompetitorSheet(fixture(LISTINGS));
    expect(s.problems).toEqual([]);
    expect(s.lines).toHaveLength(23);
    const first = s.lines[0];
    expect(first.competitor).toBe("TiffinCo (Sample)");
    expect(first.product_id).toBe("B0COMP0001");
    expect(first.price).toBe(519);
    expect(first.mrp).toBe(899);
    expect(first.rating).toBe(3.6);
    expect(first.reviews).toBe(1361);
    expect(first.sales_rank).toBe(22769);
    expect(first.monthly_units).toBe(402);
    expect(first.monthly_revenue).toBe(208638);
    expect(first.url).toMatch(/^https:\/\/www\.amazon\.in/);
    // Lines travel to the server as tuples and pass validation.
    expect(importResearchSchema.safeParse({ brand_id: "00000000-0000-4000-8000-000000000001", kind: "competitors", marketplace: "amazon", file_name: LISTINGS, lines: s.lines.map(toListingTuple) }).success).toBe(true);
  });

  it("reads search terms and adds up repeated ones", () => {
    const s = readKeywordSheet(fixture(TERMS));
    expect(s.lines).toHaveLength(15);
    expect(s.lines[0]).toMatchObject({ keyword: "steel lunch box", search_volume: 62000, competing_products: 4100 });
    const repeated = readKeywordSheet([
      ["Customer Search Term", "Impressions", "Clicks"],
      ["Steel  Bottle", "100", "4"],
      ["steel bottle", "50", "1"],
      ["Total", "150", "5"],
    ]);
    expect(repeated.lines).toEqual([{ keyword: "steel bottle", search_volume: null, search_rank: null, impressions: 150, clicks: 5, purchases: null, competing_products: null }]);
    expect(importResearchSchema.safeParse({ brand_id: "00000000-0000-4000-8000-000000000001", kind: "keywords", marketplace: "amazon", file_name: TERMS, lines: s.lines.map(toKeywordTuple) }).success).toBe(true);
  });

  it("explains a file it can't read", () => {
    expect(readCompetitorSheet([["a", "b"], ["1", "2"]]).problems[0]).toMatch(/No product title/);
    expect(readKeywordSheet([["a", "b"]]).problems[0]).toMatch(/No search term/);
  });
});

describe("market analysis", () => {
  const analysis = analyseMarket({
    brandName: "Steelnest (Sample)",
    brief,
    listings: readCompetitorSheet(fixture(LISTINGS)).lines.map((l) => ({ ...l, marketplace: "amazon" })),
    keywords: readKeywordSheet(fixture(TERMS)).lines.map((k) => ({ ...k, marketplace: "amazon" })),
    pricingPrices: [{ marketplace: "flipkart", competitor: "HomeChef", product: "Lunch box", price: 749 }],
    adTerms: [
      { marketplace: "amazon", search_term: "steel lunch box", impressions: 999, clicks: 9, orders: 1 },
      { marketplace: "amazon", search_term: "Office Tiffin", impressions: 400, clicks: 6, orders: 1 },
      { marketplace: "amazon", search_term: "b0abcdefgh", impressions: 10, clicks: 1, orders: 0 },
    ],
    ownProducts: [
      { sku: "A", name: "Lunch box", category: null, selling_price: 899, mrp: 1299 },
      { sku: "B", name: "Bottle", category: null, selling_price: 649, mrp: 999 },
      { sku: "C", name: "Kadai", category: null, selling_price: 1799, mrp: 1499 },
    ],
  });

  it("leaves the brand's own listings out of the competitors", () => {
    expect(analysis.coverage.listings).toBe(21);
    expect(analysis.competitors.map((c) => c.name)).not.toContain("Steelnest (Sample)");
  });

  it("works out a landscape per marketplace", () => {
    const amazon = analysis.landscape.find((l) => l.marketplace === "amazon")!;
    expect(amazon.listings).toBe(21);
    expect(amazon.priceBand!.min).toBeLessThanOrEqual(amazon.priceBand!.median);
    expect(amazon.top3SharePct).toBeGreaterThan(0);
    expect(amazon.top3SharePct).toBeLessThanOrEqual(100);
    // Flipkart only has a Pricing-agent price: a band, no listings.
    const flipkart = analysis.landscape.find((l) => l.marketplace === "flipkart")!;
    expect(flipkart).toMatchObject({ listings: 0, priceBand: { count: 1, median: 749 } });
    expect(analysis.ownPrices).toMatchObject({ median: 899, count: 3 });
    expect(analysis.pricePosition.map((p) => p.marketplace)).toEqual(["amazon"]);
  });

  it("ranks competitors by estimated revenue and merges every source", () => {
    const revenues = analysis.competitors.filter((c) => c.monthlyRevenue !== null).map((c) => c.monthlyRevenue!);
    expect(revenues).toEqual([...revenues].sort((a, b) => b - a));
    const shares = analysis.competitors.reduce((a, c) => a + (c.revenueSharePct ?? 0), 0);
    expect(Math.round(shares)).toBe(100);
    const homeChef = analysis.competitors.find((c) => c.name === "HomeChef (Sample)")!;
    expect(homeChef.sources).toEqual(["uploaded listings", "pricing agent"]);
    expect(homeChef.marketplaces).toEqual(["amazon", "flipkart"]);
    expect(analysis.competitors.find((c) => c.name === "UrbanTiffin (Sample)")!.sources).toContain("named in the brief");
    expect(analysis.competitors.find((c) => c.name === "Kitchen Star")).toMatchObject({ listings: 0, sources: ["named in the brief"] });
  });

  it("uses ad search terms only where no keyword file covers them, and spots branded terms", () => {
    expect(analysis.keywords.filter((k) => k.source === "ad report").map((k) => k.keyword)).toEqual(["office tiffin"]);
    expect(analysis.keywordTotals).toMatchObject({ terms: 16, withVolume: 15 });
    expect(analysis.keywords.filter((k) => k.branded).map((k) => k.keyword).sort()).toEqual(["steelcraft bottle", "tiffinco lunch box"]);
    expect(analysis.keywords[0].keyword).toBe("steel water bottle 1 litre");
  });

  it("turns the numbers into signals and notes", () => {
    expect(analysis.signals.some((s) => /search terms don't name any brand/.test(s))).toBe(true);
    expect(analysis.signals.some((s) => /inside the brand's target price range/.test(s))).toBe(true);
    expect(analysis.notes.some((n) => /Flipkart/.test(n))).toBe(true);
  });

  it("says what is missing when there is no data", () => {
    const empty = analyseMarket({ brandName: "Acme", brief, listings: [], keywords: [], pricingPrices: [], adTerms: [], ownProducts: [] });
    expect(empty.competitors.map((c) => c.name)).toEqual(["UrbanTiffin", "Kitchen Star"].sort((a, b) => a.localeCompare(b)));
    expect(empty.notes).toHaveLength(3);
    expect(empty.landscape).toEqual([]);
  });
});

describe("helpers", () => {
  it("compares brand names loosely", () => {
    expect(brandKey("Prestige India Pvt Ltd")).toBe(brandKey("PRESTIGE "));
    expect(brandKey("Steelnest (Sample)")).toBe("steelnest");
  });
  it("works out price bands", () => {
    expect(priceBand([100, 200, 300, 400, 500])).toEqual({ count: 5, min: 100, p25: 200, median: 300, p75: 400, max: 500 });
    expect(priceBand([])).toBeNull();
  });
  it("suggests marketplaces by category", () => {
    expect(defaultMarketplaces("Fashion & Apparel")).toContain("myntra");
    expect(defaultMarketplaces("Beauty & Personal Care")).toContain("nykaa");
    expect(defaultMarketplaces("Home & Kitchen")).toEqual(["amazon", "flipkart"]);
  });
  it("validates the brief", () => {
    const ok = researchBriefSchema.safeParse({ brand_id: "00000000-0000-4000-8000-000000000001", target_marketplaces: ["amazon", "blinkit"], price_min: "499", price_max: "", focus: "", web_research: true });
    expect(ok.success && ok.data).toMatchObject({ price_min: 499, price_max: null, focus: null });
    expect(researchBriefSchema.safeParse({ brand_id: "00000000-0000-4000-8000-000000000001", target_marketplaces: [], web_research: true }).success).toBe(false);
    expect(researchBriefSchema.safeParse({ brand_id: "00000000-0000-4000-8000-000000000001", target_marketplaces: ["amazon"], price_min: 900, price_max: 100, web_research: false }).success).toBe(false);
  });
});
