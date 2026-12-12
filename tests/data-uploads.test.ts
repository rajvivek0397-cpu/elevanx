import { describe, expect, it } from "vitest";
import { AGENT_KEYS, AGENT_NEEDS, agentReadiness, buildSourceRows, readiness, SOURCE_KEYS, SOURCES, uploadHref, type DataCounts } from "@/lib/domain/data-uploads";

const BRAND = "11111111-1111-4111-8111-111111111111";
const empty = () => Object.fromEntries(SOURCE_KEYS.map((k) => [k, { files: 0, lastAt: null }])) as DataCounts;

describe("data uploads hub", () => {
  it("lists every source once", () => {
    expect(SOURCES.map((s) => s.key).sort()).toEqual([...SOURCE_KEYS].sort());
  });

  it("every agent has at least one source, and Returns reads the shared marketplace reports", () => {
    for (const a of AGENT_KEYS) expect(AGENT_NEEDS[a].length).toBeGreaterThan(0);
    expect(AGENT_NEEDS.returns).toEqual(["mp_sales", "mp_returns"]);
    expect(uploadHref("mp_returns", BRAND, null)).toBe(`/audits/marketplace/${BRAND}#upload`);
    expect(uploadHref("mp_sales", BRAND, null)).toBe(uploadHref("mp_listings", BRAND, null));
  });

  it("sends costs to the SKU sheet upload until there is an analysis", () => {
    const rows = buildSourceRows(BRAND, empty(), null);
    const costs = rows.find((r) => r.key === "costs")!;
    expect(costs.status).toBe("needs_sku_sheet");
    expect(costs.href).toBe(`/intelligence/new?brand=${BRAND}`);
    const withRun = buildSourceRows(BRAND, empty(), "run-1").find((r) => r.key === "costs")!;
    expect(withRun.status).toBe("missing");
    expect(withRun.href).toBe("/pricing/run-1#upload");
  });

  it("counts ready files and flags tables that need the database update", () => {
    const counts = empty();
    counts.mp_sales = { files: 2, lastAt: "2026-12-01T00:00:00Z" };
    counts.mp_returns = { files: 1, lastAt: "2026-12-02T00:00:00Z" };
    counts.ads = null;
    const rows = buildSourceRows(BRAND, counts, null);
    expect(rows.find((r) => r.key === "mp_sales")!.detail).toBe("2 sales reports");
    expect(rows.find((r) => r.key === "ads")!.status).toBe("setup_needed");
    expect(readiness(rows).ready).toBe(2);
    const returns = agentReadiness(rows).find((a) => a.agent === "returns")!;
    expect(returns).toMatchObject({ ready: 2, total: 2, missing: [] });
    expect(agentReadiness(rows).find((a) => a.agent === "research")!.total).toBe(0);
  });
});
