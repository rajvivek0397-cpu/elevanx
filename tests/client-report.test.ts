import { describe, expect, it } from "vitest";
import { headlineKpis, includedSections, missingSections, openingSummary, topPriorities, type ClientReportData } from "@/lib/domain/client-report";
import { steelnestReport } from "./helpers/steelnest-report";

const empty = (): ClientReportData => ({
  brand: { id: "b", name: "Acme", category: "Home", country: "IN", website_url: null },
  preparedBy: "Team",
  generatedAt: "2026-12-11T10:00:00.000Z",
  audit: null,
  launch: null,
  performance: null,
  leakage: null,
  catalogue: null,
  pricing: null,
  inventory: null,
  ads: null,
  unavailable: [],
});

describe("client report from the Steelnest sample files", () => {
  const data = steelnestReport();

  it("includes every section that has data and lists the rest as missing", () => {
    expect(includedSections(data)).toEqual(["performance", "leakage", "catalogue", "pricing", "inventory", "ads"]);
    // No audit yet: suggest the website audit and the launch audit.
    expect(missingSections(data)).toEqual(["audit", "launch"]);
  });

  it("shows the headline numbers worked out by the agents", () => {
    const kpis = Object.fromEntries(headlineKpis(data).map((k) => [k.key, k]));
    expect(kpis.leakage).toMatchObject({ value: "₹4,17,036", tone: "bad" });
    expect(kpis.ads).toMatchObject({ value: "₹3,642", tone: "warn" });
    expect(kpis.stock).toMatchObject({ value: "3", tone: "bad" });
    expect(kpis.margin).toMatchObject({ value: "15.4%", tone: "warn" });
    expect(kpis.sales).toMatchObject({ value: "₹3,42,581", tone: "warn" });
    expect(headlineKpis(data)).toHaveLength(5);
  });

  it("picks priorities from every area, most urgent first", () => {
    const p = topPriorities(data);
    expect(p).toHaveLength(8);
    expect(new Set(p.map((x) => x.area))).toEqual(new Set(["performance", "leakage", "inventory", "ads", "pricing", "catalogue"]));
    expect(p[0]).toMatchObject({ area: "leakage", title: "Restock the listing on Amazon: SAMPLE-ST-002 (about ₹97,350 a month)" });
    expect(p.map((x) => x.urgency)).toEqual([...p.map((x) => x.urgency)].sort());
  });

  it("opens with a summary built from the numbers only", () => {
    expect(openingSummary(data)).toBe(
      "Marketplace sales are down 8.2% to about ₹3,42,581 a month, about ₹4,17,036 of marketplace sales is leaking every month, ₹3,642 of ad spend brought no orders, 1 SKU is out of stock or about to run out and 2 marketplace listings sell at a loss. The priorities below are the fixes we would start with.",
    );
  });

  it("lists loss-making listings worst first", () => {
    expect(data.pricing!.lossMakers.map((l) => `${l.sku} ${l.marketplace}`)).toEqual(["SAMPLE-ST-009 amazon", "SAMPLE-ST-009 flipkart"]);
    expect(data.pricing!.lossMakers[0].profit).toBeLessThan(0);
  });
});

describe("client report with little or no data", () => {
  it("has nothing to show and suggests every section", () => {
    const data = empty();
    expect(includedSections(data)).toEqual([]);
    expect(headlineKpis(data)).toEqual([]);
    expect(topPriorities(data)).toEqual([]);
    expect(missingSections(data)).toHaveLength(8);
    expect(openingSummary(data)).toMatch(/^This report brings together/);
  });

  it("doesn't suggest a launch audit when a website audit exists", () => {
    const data = { ...empty(), audit: { id: "a", completedAt: "2026-12-10", score: 62, report: {} as never } };
    expect(missingSections(data)).not.toContain("launch");
    expect(headlineKpis({ ...data, audit: { ...data.audit, report: { top_actions: [] } as never } })[0]).toMatchObject({ key: "score", value: "62/100", tone: "warn" });
  });

  it("keeps one agent from filling the priority list", () => {
    const base = steelnestReport();
    const data = { ...empty(), leakage: base.leakage, ads: base.ads };
    const areas = topPriorities(data, 4).map((p) => p.area);
    expect(areas.filter((a) => a === "ads")).toHaveLength(1);
    expect(areas.filter((a) => a === "leakage")).toHaveLength(3);
  });
});
