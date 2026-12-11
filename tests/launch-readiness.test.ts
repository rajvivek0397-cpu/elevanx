import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const parse = vi.fn();
vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const real = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  class FakeAnthropic {
    static APIError = real.default.APIError;
    static AuthenticationError = real.default.AuthenticationError;
    static PermissionDeniedError = real.default.PermissionDeniedError;
    static RateLimitError = real.default.RateLimitError;
    static BadRequestError = real.default.BadRequestError;
    static APIConnectionTimeoutError = real.default.APIConnectionTimeoutError;
    static APIConnectionError = real.default.APIConnectionError;
    beta = { messages: { parse } };
  }
  return { ...real, default: FakeAnthropic };
});

import { auditFieldErrors, auditRequestFromForm, auditRequestSchema } from "@/lib/validation/audit";
import { launchReportSchema, type LaunchModelOutput } from "@/lib/validation/launch-readiness";
import { catalogueFacts, marginsByMarketplace } from "@/lib/domain/launch-readiness";
import { DEFAULT_PRICING_SETTINGS } from "@/lib/domain/pricing";
import { overallScore } from "@/lib/validation/audit-report";
import { runLaunchAudit } from "@/lib/audit-engine/launch";

const UUID = "3f1c2b8e-4a5d-4c6e-9f7a-1b2c3d4e5f60";
const answers = { gst: "registered", trademark: "applied", licences: "have", barcodes: "some", photos: "basic", packaging: "unsure", fulfilment: "undecided" };

describe("launch audit request", () => {
  it("needs no website but every checklist answer", () => {
    const ok = auditRequestSchema.safeParse({ brand_id: UUID, audit_type: "launch", launch: { ...answers, target_marketplaces: ["amazon"] } });
    expect(ok.success).toBe(true);
    const bad = auditRequestSchema.safeParse({ brand_id: UUID, audit_type: "launch", launch: { ...answers, gst: undefined } });
    expect(bad.success).toBe(false);
    if (!bad.success) expect(auditFieldErrors(bad.error).gst?.[0]).toContain("GST registration");
  });

  it("still requires a website for basic and advanced audits", () => {
    expect(auditRequestSchema.safeParse({ brand_id: UUID, audit_type: "advanced" }).success).toBe(false);
    expect(auditRequestSchema.safeParse({ brand_id: UUID, website_url: "acme.in" }).success).toBe(true);
  });

  it("reads the form, including several marketplaces", () => {
    const fd = new FormData();
    fd.set("brand_id", UUID);
    fd.set("audit_type", "launch");
    for (const [k, v] of Object.entries(answers)) fd.set(k, v);
    fd.append("target_marketplaces", "amazon");
    fd.append("target_marketplaces", "nykaa");
    fd.set("notes", "  ");
    const parsed = auditRequestSchema.parse(auditRequestFromForm(fd));
    expect(parsed.audit_type).toBe("launch");
    if (parsed.audit_type === "launch") {
      expect(parsed.launch.target_marketplaces).toEqual(["amazon", "nykaa"]);
      expect(parsed.launch.notes).toBeUndefined();
    }
  });
});

describe("launch numbers", () => {
  const skus = [
    { sku: "A", name: "Face wash", category: "Beauty", mrp: 299, sellingPrice: 249, gstRate: 18, weight: "200 g", costs: { unitCost: 60, packagingCost: 10, otherCost: 0 } },
    { sku: "B", name: "Cheap soap", category: "Beauty", mrp: 99, sellingPrice: 99, gstRate: 18, weight: "100 g", costs: { unitCost: 70, packagingCost: 5, otherCost: 0 } },
    { sku: "C", name: "No cost yet", category: undefined, mrp: 500, sellingPrice: 450 },
  ];

  it("summarises the catalogue", () => {
    const f = catalogueFacts(skus);
    expect(f).toMatchObject({ skus: 3, withMrp: 3, withSellingPrice: 3, sellingAboveMrp: 0, missingWeight: 1, missingGstRate: 1, withCosts: 2 });
    expect(f.categories).toEqual([
      { name: "Beauty", count: 2 },
      { name: "Uncategorised", count: 1 },
    ]);
  });

  it("works out margins per marketplace only for SKUs with costs", () => {
    const m = marginsByMarketplace(skus, DEFAULT_PRICING_SETTINGS);
    expect(m.map((x) => x.marketplace)).toEqual(["Amazon.in", "Flipkart"]);
    for (const mp of m) {
      expect(mp.skusPriced).toBe(2);
      expect(mp.lossMaking).toBeGreaterThanOrEqual(1);
      expect(mp.worst[0].sku).toBe("B");
    }
  });
});

// A minimal stand-in for the Supabase query builder: every chain resolves to the fixture for its table.
function fakeSupabase(tables: Record<string, unknown>) {
  return {
    from(table: string) {
      const data = tables[table] ?? [];
      const result = { data, error: null };
      const single = { data: Array.isArray(data) ? (data[0] ?? null) : data, error: null };
      const builder: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order", "limit", "in"]) builder[m] = () => builder;
      builder.maybeSingle = async () => single;
      builder.then = (resolve: (v: unknown) => unknown) => resolve(result);
      return builder;
    },
  };
}

const area = { assessed: true, score: 60, summary: "s", findings: [] };
const output: LaunchModelOutput = {
  summary: "Nearly ready",
  ready_in_weeks: 4,
  areas: { business_compliance: area, catalogue_data: area, content_images: { ...area, score: 40 }, pricing_margins: area, operations: { ...area, assessed: false, score: null } },
  channel_plan: [{ marketplace: "amazon", fit: "high", recommended_order: 1, reason: "r", requirements: ["Brand Registry"] }],
  launch_plan: [{ phase: "Weeks 1-2", title: "Fix data", steps: ["Add HSN codes"] }],
  top_actions: [{ title: "t", detail: "d", area: "catalogue_data", impact: "high", effort: "low" }],
  blockers: [],
  limitations: [],
};

describe("runLaunchAudit", () => {
  beforeEach(() => parse.mockReset());

  it("sends checklist, product analysis and margins to the analysis model and returns a valid report", async () => {
    parse.mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: output });
    const supabase = fakeSupabase({
      product_intelligence_runs: [{ id: "run1", file_name: "skus.xlsx", sku_count: 2, created_at: "2026-12-11", summary: { averageReadiness: 62, readyToList: 1, coverage: [], issues: [] } }],
      product_intelligence_items: [
        { sku: "A", name: "Face wash", readiness: 80, missing: [], attributes: { category: "Beauty", mrp: 299, selling_price: 249, gst_rate: 18, weight: "200 g" } },
        { sku: "B", name: "Soap", readiness: 40, missing: ["hsn_code"], attributes: { mrp: 99, selling_price: 99 } },
      ],
      pricing_costs: [{ sku: "A", unit_cost: 60, packaging_cost: 10, other_cost: 0 }],
      pricing_settings: [],
    });
    const ws = { organization: { id: "org" } } as never;
    const config = { apiKey: "k", analysisModel: "claude-opus-5-5", extractionModel: "claude-haiku-5-5" };
    const report = await runLaunchAudit(supabase as never, ws, config, {
      brandId: "b",
      brand: { name: "Acme", category: "Beauty", country: "IN" },
      inputs: { ...answers, target_marketplaces: ["amazon"] } as never,
    });

    expect(launchReportSchema.safeParse(report).success).toBe(true);
    expect(report.evidence).toEqual({
      catalogue_skus: 2,
      product_analysis: { file: "skus.xlsx", skus: 2, average_readiness: 62, ready_to_list: 1 },
      skus_with_costs: 1,
      marketplaces_priced: ["Amazon.in", "Flipkart"],
    });
    expect(overallScore(report.areas)).toBe(55);

    const req = parse.mock.calls[0][0];
    expect(req.model).toBe("claude-opus-5-5");
    expect(req.fallbacks).toBe("default");
    const sent = req.messages[0].content as string;
    expect(sent).toContain("Applied (TM)");
    expect(sent).toContain("lowest_readiness_skus");
    expect(sent).toContain("by_marketplace");
  });
});
