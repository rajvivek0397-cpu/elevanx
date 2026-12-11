import { describe, expect, it } from "vitest";
import { agentHref, overviewTotals, rateBrand, sortByUrgency, type BrandSnapshot } from "@/lib/domain/brand-overview";

const empty = { state: "empty" } as const;
const brand = (over: Partial<BrandSnapshot> = {}): BrandSnapshot => ({
  id: "b1",
  name: "SteelNest",
  category: "Kitchen",
  audit: empty,
  leakage: empty,
  stock: empty,
  ads: empty,
  pricing: empty,
  ...over,
});

const stock = (o: Partial<{ outOfStock: number; runningOut: number; reorder: number; highAlerts: number }> = {}) =>
  ({ state: "ok", data: { skuCount: 10, outOfStock: 0, runningOut: 0, reorder: 0, highAlerts: 0, otherAlerts: 0, topAlert: null, ...o } }) as const;

describe("rateBrand", () => {
  it("says no data when no agent has anything", () => {
    expect(rateBrand(brand())).toEqual({ level: "no_data", findings: [], sectionsWithData: 0 });
  });

  it("is healthy when the data has no issues", () => {
    const r = rateBrand(brand({ audit: { state: "ok", data: { id: "a1", score: 82, type: "basic", completedAt: null } }, stock: stock() }));
    expect(r.level).toBe("good");
    expect(r.sectionsWithData).toBe(2);
  });

  it("flags stock-outs, loss-making SKUs and poor scores as needing attention, linked to the agent", () => {
    const r = rateBrand(
      brand({
        audit: { state: "ok", data: { id: "a1", score: 42, type: "advanced", completedAt: null } },
        stock: stock({ outOfStock: 2, runningOut: 1 }),
        pricing: { state: "ok", data: { runId: "r1", skuCount: 5, withCost: 5, lossMaking: 1, belowTarget: 3, averageMarginPct: 8, targetMarginPct: 20 } },
      }),
    );
    expect(r.level).toBe("attention");
    expect(r.findings.map((f) => [f.area, f.level])).toEqual([
      ["audit", "attention"],
      ["stock", "attention"],
      ["pricing", "attention"],
    ]);
    expect(r.findings[1].text).toBe("3 SKUs out of stock or about to run out");
    expect(r.findings.map((f) => f.href)).toEqual(["/audits/a1", "/inventory/b1", "/pricing/r1"]);
  });

  it("rates leakage by its share of marketplace sales", () => {
    const leak = (monthlyLoss: number, monthlyRevenue: number | null) =>
      rateBrand(brand({ leakage: { state: "ok", data: { monthlyLoss, monthlyRevenue, issues: 1, topKind: { label: "Lost buy box", count: 1, monthlyLoss } } } }));
    expect(leak(5000, 100000).level).toBe("watch");
    expect(leak(15000, 100000).level).toBe("attention");
    expect(leak(15000, null).level).toBe("watch");
    expect(leak(0, 100000).level).toBe("good");
    expect(leak(15000, 100000).findings[0].text).toBe("Losing about ₹15,000 a month in marketplace sales (mostly lost buy box)");
  });

  it("rates ads by wasted share, then ACoS against target", () => {
    const ads = (o: Partial<{ spend: number; acosPct: number | null; wastedSpend: number; wastedSharePct: number | null }>) =>
      rateBrand(
        brand({
          ads: { state: "ok", data: { spend: 10000, adSales: 40000, acosPct: 25, targetAcosPct: 30, wastedSpend: 0, wastedSharePct: 0, wastingCampaigns: 0, negateTerms: 0, ...o } },
        }),
      );
    expect(ads({}).level).toBe("good");
    expect(ads({ acosPct: 45 }).level).toBe("watch");
    expect(ads({ wastedSpend: 2500, wastedSharePct: 25 }).level).toBe("attention");
    expect(ads({ acosPct: null }).level).toBe("attention");
    expect(ads({ spend: 0, acosPct: null }).level).toBe("good");
  });

  it("ignores errored sections", () => {
    expect(rateBrand(brand({ stock: { state: "error", message: "x" } })).level).toBe("no_data");
  });
});

describe("overviewTotals and sorting", () => {
  it("adds up only brands with data and sorts urgent brands first", () => {
    const a = brand({ id: "a", name: "Alpha", stock: stock() });
    const b = brand({ id: "b", name: "Beta", stock: stock({ outOfStock: 1, runningOut: 2 }), audit: { state: "ok", data: { id: "x", score: 60, type: "basic", completedAt: null } } });
    const c = brand({ id: "c", name: "Gamma", audit: { state: "ok", data: { id: "y", score: 80, type: "basic", completedAt: null } } });
    const rows = [a, b, c].map((x) => ({ ...x, rating: rateBrand(x) }));
    const t = overviewTotals(rows, rows.map((r) => r.rating));
    expect(t).toMatchObject({ brands: 3, needsAttention: 1, urgentStockSkus: 3, stockBrands: 2, averageAuditScore: 70, auditedBrands: 2, leakageBrands: 0 });
    expect(sortByUrgency(rows).map((r) => r.name)).toEqual(["Beta", "Alpha", "Gamma"]);
  });

  it("links empty sections to the agent's start page", () => {
    expect(agentHref("audit", brand())).toBe("/audits");
    expect(agentHref("pricing", brand())).toBe("/pricing");
    expect(agentHref("ads", brand())).toBe("/ads/b1");
  });
});
