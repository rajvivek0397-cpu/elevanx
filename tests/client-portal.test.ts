import { describe, expect, it } from "vitest";
import { listingProgress, ratePct, storagePathFor, summariseSales, summariseStock, type DailyLine } from "@/lib/domain/client-portal";
import { estimateCostUsd, priceOf, usageFromResponse } from "@/lib/domain/ai-usage";
import { decisionSchema, inviteSchema, subscriptionSchema } from "@/lib/validation/client-portal";

const line = (day: string, over: Partial<DailyLine> = {}): DailyLine => ({ marketplace: "amazon", sku: "A1", day, units: 1, revenue: 100, cancelled_units: 0, returned_units: 0, ...over });

describe("summariseSales", () => {
  it("returns empty totals without data", () => {
    const s = summariseSales([]);
    expect(s.dataTo).toBeNull();
    expect(s.revenueChangePct).toBeNull();
  });

  it("compares the last 30 days with the 30 before, ending at the last day with data", () => {
    const lines = [line("2026-11-30", { revenue: 300, units: 3 }), line("2026-11-01", { revenue: 100 }), line("2026-10-31", { revenue: 200, units: 2, returned_units: 1 }), line("2026-09-01", { revenue: 999 })];
    const s = summariseSales(lines);
    expect(s.dataTo).toBe("2026-11-30");
    expect(s.current.revenue).toBe(400);
    expect(s.previous.revenue).toBe(200);
    expect(s.previous.returned).toBe(1);
    expect(s.revenueChangePct).toBe(100);
    expect(s.topSkus[0]).toMatchObject({ sku: "A1", revenue: 400 });
  });

  it("does not compare when the data starts inside the current window", () => {
    const s = summariseSales([line("2026-11-30"), line("2026-11-20")]);
    expect(s.revenueChangePct).toBeNull();
  });

  it("splits by marketplace and groups weeks from Monday", () => {
    const s = summariseSales([line("2026-11-30", { marketplace: "flipkart", revenue: 50 }), line("2026-11-25"), line("2026-11-24")]);
    expect(s.byMarketplace.map((m) => m.marketplace)).toEqual(["amazon", "flipkart"]);
    expect(s.weekly).toEqual([
      { weekStart: "2026-11-23", revenue: 200, units: 2 },
      { weekStart: "2026-11-30", revenue: 50, units: 1 },
    ]);
  });
});

describe("summariseStock", () => {
  const uploads = [
    { id: "old", source: "amazon", as_of: "2026-11-01", created_at: "2026-11-01T00:00:00Z" },
    { id: "new", source: "amazon", as_of: "2026-11-20", created_at: "2026-11-20T00:00:00Z" },
    { id: "wh", source: "warehouse", as_of: "2026-11-18", created_at: "2026-11-18T00:00:00Z" },
  ];
  const row = (upload_id: string, sku: string, available: number) => ({ upload_id, source: "x", location: null, sku, name: null, available, inbound: 0, unsellable: 0 });

  it("uses only the newest upload per source and adds them up by SKU", () => {
    const s = summariseStock(uploads, [row("old", "A1", 99), row("new", "a1", 10), row("wh", "A1", 5), row("new", "B2", 0)], new Map([["A1", 30]]));
    expect(s.asOf).toBe("2026-11-20");
    expect(s.sources).toEqual(["amazon", "warehouse"]);
    expect(s.available).toBe(15);
    expect(s.outOfStock).toEqual(["B2"]);
    expect(s.bySku.find((x) => x.sku.toUpperCase() === "A1")?.daysOfCover).toBe(15);
  });
});

describe("listingProgress", () => {
  it("counts each SKU once, approved first", () => {
    const p = listingProgress(["A1", "B2", "C3", "D4"], [
      { sku: "a1", status: "draft" },
      { sku: "A1", status: "approved" },
      { sku: "B2", status: "draft" },
    ]);
    expect(p).toEqual({ total: 4, approved: 1, draft: 1, notStarted: 2, pct: 25 });
  });
});

describe("helpers", () => {
  it("ratePct", () => {
    expect(ratePct(1, 0)).toBeNull();
    expect(ratePct(1, 3)).toBe(33.3);
  });

  it("storagePathFor keeps files inside the brand folder", () => {
    const p = storagePathFor("b-1", "../../Sales Report (Nov).XLSX", "r1");
    expect(p.startsWith("b-1/r1/")).toBe(true);
    expect(p.split("/")).toHaveLength(3);
    expect(p.endsWith(".xlsx")).toBe(true);
  });
});

describe("AI cost estimates", () => {
  it("prices Opus 5.5 input, output, cache and web search", () => {
    const usd = estimateCostUsd({ model: "claude-opus-5-5", inputTokens: 1_000_000, outputTokens: 100_000, cacheReadTokens: 1_000_000, cacheWriteTokens: 0, webSearches: 3 });
    expect(usd).toBeCloseTo(4 + 2 + 0.2 + 0.03, 6);
  });

  it("falls back to the family price, then to Opus", () => {
    expect(priceOf("claude-haiku-5-5-20270101").input).toBe(0.1);
    expect(priceOf("some-new-model").input).toBe(4);
  });

  it("reads usage from a Messages API body and ignores other JSON", () => {
    expect(usageFromResponse({ type: "error" })).toBeNull();
    expect(
      usageFromResponse({ type: "message", model: "claude-haiku-5-5", usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: null, server_tool_use: { web_search_requests: 2 } } }),
    ).toEqual({ model: "claude-haiku-5-5", inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 2 });
  });
});

describe("client portal validation", () => {
  const brand = "11111111-1111-4111-8111-111111111111";
  it("lower-cases invite emails", () => {
    expect(inviteSchema.parse({ brand_id: brand, email: " Asha@Brand.IN " }).email).toBe("asha@brand.in");
    expect(inviteSchema.safeParse({ brand_id: brand, email: "nope" }).success).toBe(false);
  });

  it("needs a comment when asking for changes", () => {
    expect(decisionSchema.safeParse({ id: brand, brand_id: brand, decision: "changes_requested", comment: "" }).success).toBe(false);
    expect(decisionSchema.safeParse({ id: brand, brand_id: brand, decision: "approved" }).success).toBe(true);
  });

  it("checks plan services against the list", () => {
    const ok = subscriptionSchema.safeParse({ brand_id: brand, plan_name: "Growth", services: ["listings"], monthly_fee: "45000", started_on: "2026-12-01" });
    expect(ok.success).toBe(true);
    expect(subscriptionSchema.safeParse({ brand_id: brand, plan_name: "Growth", services: ["teleport"], monthly_fee: "1", started_on: "2026-12-01" }).success).toBe(false);
  });
});
