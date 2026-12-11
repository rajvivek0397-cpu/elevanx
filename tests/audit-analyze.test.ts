import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const parse = vi.fn();
vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const real = await importOriginal<typeof import("@anthropic-ai/sdk")>();
  class FakeAnthropic {
    static AuthenticationError = real.default.AuthenticationError;
    static PermissionDeniedError = real.default.PermissionDeniedError;
    static RateLimitError = real.default.RateLimitError;
    static BadRequestError = real.default.BadRequestError;
    static APIConnectionTimeoutError = real.default.APIConnectionTimeoutError;
    static APIConnectionError = real.default.APIConnectionError;
    static APIError = real.default.APIError;
    beta = { messages: { parse } };
  }
  return { ...real, default: FakeAnthropic };
});

import { analyseBrand, AuditAnalysisError } from "@/lib/audit-engine/analyze";
import { analysePricing } from "@/lib/domain/audit-pricing";
import { extractPage } from "@/lib/audit-engine/extract";
import type { AuditModelOutput } from "@/lib/validation/audit-report";

const config = { apiKey: "test", analysisModel: "claude-opus-5-5", extractionModel: "claude-haiku-5-5" };
const area = { assessed: true, score: 70, summary: "ok", findings: [] };
const output: AuditModelOutput = {
  summary: "Summary",
  areas: { website_ux: area, product_content: area, image_quality: area, pricing_strategy: area, marketplace_readiness: area },
  sales_leakage_signals: [],
  top_actions: [],
  limitations: [],
};
const evidence = {
  pages: [extractPage("<h1>Acme</h1>", "https://acme.in/", 200)],
  websiteProducts: [],
  shopifyCatalog: false,
  images: [{ url: "https://acme.in/a.jpg", label: "Main image", mediaType: "image/jpeg" as const, base64: "AAAA" }],
  notes: [],
};
const input = {
  brand: { name: "Acme", category: "Beauty", country: "IN" },
  websiteUrl: "https://acme.in/",
  auditType: "basic" as const,
  evidence,
  catalogue: [],
  pricing: analysePricing([], []),
};

beforeEach(() => parse.mockReset());

describe("analyseBrand", () => {
  it("uses the cheaper model on images, then the stronger model with fallbacks for the report", async () => {
    parse
      .mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: { images: [], pages: [] } })
      .mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: output });
    const res = await analyseBrand(config, input);
    expect(res.output.summary).toBe("Summary");

    const [extraction, analysis] = parse.mock.calls.map((c) => c[0]);
    expect(extraction.model).toBe("claude-haiku-5-5");
    expect(extraction.fallbacks).toBeUndefined();
    expect(extraction.messages[0].content.some((b: { type: string }) => b.type === "image")).toBe(true);
    expect(analysis.model).toBe("claude-opus-5-5");
    expect(analysis.fallbacks).toBe("default");
    expect(analysis.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(analysis.output_config.effort).toBe("high");
    expect(JSON.stringify(analysis.messages)).not.toContain("catalogue_skus");
  });

  it("turns a refusal into a readable failure", async () => {
    parse
      .mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: { images: [], pages: [] } })
      .mockResolvedValueOnce({ stop_reason: "refusal", parsed_output: null });
    await expect(analyseBrand(config, input)).rejects.toBeInstanceOf(AuditAnalysisError);
  });

  it("rejects a report with out-of-range scores", async () => {
    parse
      .mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: { images: [], pages: [] } })
      .mockResolvedValueOnce({ stop_reason: "end_turn", parsed_output: { ...output, areas: { ...output.areas, website_ux: { ...area, score: 400 } } } });
    await expect(analyseBrand(config, input)).rejects.toThrow(/expected shape/);
  });

  it("explains API errors without leaking details", async () => {
    parse.mockRejectedValueOnce(new Error("socket hang up"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(analyseBrand(config, input)).rejects.toThrow("The AI analysis failed.");
    spy.mockRestore();
  });
});
