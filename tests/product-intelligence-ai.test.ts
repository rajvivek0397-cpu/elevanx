import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

// A local stand-in for the Claude API: records each request and replies with canned JSON.
const requests: { path: string; body: Record<string, unknown> }[] = [];
let reply: unknown = {};
let server: Server;

const message = (model: string, json: unknown) => ({
  id: "msg_test",
  type: "message",
  role: "assistant",
  model,
  content: [{ type: "text", text: JSON.stringify(json) }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 10, output_tokens: 10 },
});

beforeAll(async () => {
  server = createServer((req, res) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      const body = JSON.parse(data);
      requests.push({ path: req.url ?? "", body });
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(message(body.model, reply)));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.ANTHROPIC_API_KEY = "test-key";
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.close();
});

describe("Product Intelligence AI calls", () => {
  it("categorises a batch with the fast model and structured output", async () => {
    const { categoriseBatch } = await import("@/lib/ai/product-intelligence");
    reply = {
      products: [
        {
          sku: "A1",
          marketplace_category: "Home & Kitchen > Storage",
          product_type: "Lunch box",
          inferred_attributes: [{ attribute: "Colour", value: "Silver" }],
          relevant_missing: ["Material"],
          opportunity: "Add lifestyle images.",
          priority: "high",
        },
        { sku: "NOT-ASKED", marketplace_category: "", product_type: "", inferred_attributes: [], relevant_missing: [], opportunity: "", priority: "low" },
      ],
    };
    const out = await categoriseBatch({ name: "Acme", category: "Home & Kitchen" }, [
      { sku: "A1", missing: ["Material"], issues: [], product: { sku: "A1", title: "Silver lunch box" } },
    ]);
    expect(out.insights.map((i) => i.sku)).toEqual(["A1"]);
    const req = requests.at(-1)!;
    expect(req.path).toContain("/v1/messages");
    expect(req.body.model).toBe("claude-haiku-5-5");
    expect(req.body.output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } });
  });

  it("summarises the catalogue with the analysis model and refusal fallback", async () => {
    const { summariseCatalogue } = await import("@/lib/ai/product-intelligence");
    const { analyzeSheet } = await import("@/lib/domain/product-intelligence");
    reply = { overview: "Good start.", opportunities: [], next_steps: ["Add images"], category_gaps: [] };
    const { summary } = analyzeSheet([{ SKU: "A1", Title: "Lunch box" }]);
    const out = await summariseCatalogue({
      brand: { name: "Acme", category: "Home & Kitchen", website: null },
      summary,
      marketplaceCategories: [],
      skuNotes: [],
    });
    expect(out.insights.next_steps).toEqual(["Add images"]);
    const req = requests.at(-1)!;
    expect(req.body.model).toBe("claude-opus-5-5");
    expect(req.body.fallbacks).toBe("default");
  });
});
