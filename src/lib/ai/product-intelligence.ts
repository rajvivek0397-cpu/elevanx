import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiStepError, CLAUDE_ANALYSIS_MODEL, CLAUDE_FAST_MODEL, getClaude } from "./claude";
import type { CatalogueSummary } from "@/lib/domain/product-intelligence";

// The AI half of the Product Intelligence agent. Plain code has already
// checked the sheet; Claude only categorises products and interprets the
// numbers. Bump PROMPT_VERSION whenever a prompt or schema changes so stored
// results aren't reused for the new version.
export const PROMPT_VERSION = "pi-v1";

// ---------------------------------------------------------------------------
// Step 1: categorise products, in batches, with the cheaper model
// ---------------------------------------------------------------------------

export const skuInsightSchema = z.object({
  sku: z.string(),
  marketplace_category: z.string().describe("Category path as used on Amazon.in / Flipkart, e.g. 'Home & Kitchen > Storage > Containers'"),
  product_type: z.string().describe("Short product type, e.g. 'Steel lunch box'"),
  inferred_attributes: z
    .array(z.object({ attribute: z.string(), value: z.string() }))
    .describe("Attributes clearly stated in the title, description or bullets but missing from their own column. Never guess."),
  relevant_missing: z
    .array(z.string())
    .describe("Of the missing attributes listed for this SKU, the ones that matter for this product type"),
  opportunity: z.string().describe("One practical sentence on how to sell this SKU better online"),
  priority: z.enum(["high", "medium", "low"]).describe("How much fixing this listing would help sales"),
});
export type SkuInsight = z.infer<typeof skuInsightSchema>;

const batchSchema = z.object({ products: z.array(skuInsightSchema) });

const CATEGORISE_SYSTEM = `You are the Product Intelligence agent at ElevanX, an e-commerce accelerator that lists Indian D2C brands on Amazon.in, Flipkart and their own websites.

For each product you receive, return:
- marketplace_category: the most specific category path a marketplace would use.
- product_type: a short, plain product type.
- inferred_attributes: only attributes that are clearly written in the title, description, bullets or extra columns but are missing as their own field (for example a colour named in the title). Never guess values.
- relevant_missing: from the product's "missing" list, only the attributes that matter for this kind of product (size doesn't matter for a lamp; colour doesn't matter for spices).
- opportunity: one concrete sentence on what would most improve this listing or its sales potential, based on the data given. No invented numbers.
- priority: high, medium or low.

Return exactly one entry per input product, with the same sku. Keep each text field short.`;

export type CategoriseInput = {
  sku: string;
  missing: string[];
  issues: string[];
  product: Record<string, unknown>;
};

export async function categoriseBatch(brand: { name: string; category: string }, products: CategoriseInput[]) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");

  const response = await claude.beta.messages.parse({
    model: CLAUDE_FAST_MODEL,
    max_tokens: 16000,
    output_config: { effort: "low", format: betaZodOutputFormat(batchSchema) },
    system: [{ type: "text", text: CATEGORISE_SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: `Brand: ${brand.name} (${brand.category})\n\nProducts (JSON):\n${JSON.stringify(products)}`,
      },
    ],
  });

  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to analyse this batch.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  const parsed = response.parsed_output;
  if (!parsed) throw new AiStepError("Claude returned an unreadable answer.");

  const wanted = new Set(products.map((p) => p.sku));
  return { model: response.model, insights: parsed.products.filter((p) => wanted.has(p.sku)) };
}

// ---------------------------------------------------------------------------
// Step 2: catalogue-level opportunities, one call, with the stronger model
// ---------------------------------------------------------------------------

export const catalogueInsightsSchema = z.object({
  overview: z.string().describe("Two or three plain sentences on the state of this catalogue"),
  opportunities: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string().describe("What to do and why, in two or three sentences"),
        impact: z.enum(["high", "medium", "low"]),
        skus: z.array(z.string()).describe("Up to 10 example SKUs this applies to"),
      }),
    )
    .describe("3 to 6 opportunities, most valuable first"),
  next_steps: z.array(z.string()).describe("3 to 5 concrete actions for the ElevanX team, in order"),
  category_gaps: z
    .array(z.string())
    .describe("Product types or variants a brand like this commonly sells online that this catalogue seems to lack. Empty if unsure."),
});
export type CatalogueInsights = z.infer<typeof catalogueInsightsSchema>;

const SUMMARY_SYSTEM = `You are the Product Intelligence agent at ElevanX, an e-commerce accelerator for Indian D2C brands selling on Amazon.in, Flipkart and their own websites.

You receive a brand's catalogue analysis: numbers computed by code (attribute coverage, listing problems, prices) and a short AI note for each SKU. Turn it into advice the ElevanX team can act on this week.

Rules:
- Base every point on the data given. Quote the counts you were given; do not invent sales, traffic, revenue or demand figures. If something would need sales data, say so.
- Prefer fixes that affect many SKUs or high-priority SKUs.
- Write for a non-technical brand manager: short, plain sentences.`;

export type SummaryInput = {
  brand: { name: string; category: string; website: string | null };
  summary: CatalogueSummary;
  marketplaceCategories: { name: string; count: number }[];
  skuNotes: { sku: string; type: string; priority: string; readiness: number; note: string }[];
};

export async function summariseCatalogue(input: SummaryInput) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");

  const { summary } = input;
  const payload = {
    brand: input.brand,
    sku_count: summary.skuCount,
    average_readiness: summary.averageReadiness,
    average_completeness: summary.averageCompleteness,
    ready_to_list: summary.readyToList,
    needs_work: summary.needsWork,
    critical: summary.critical,
    attribute_coverage: summary.coverage.map((c) => ({ attribute: c.label, importance: c.importance, percent: c.percent, column_in_sheet: c.inSheet })),
    problems: summary.issues.map((i) => ({ problem: i.title, severity: i.severity, skus: i.count })),
    sheet_categories: summary.categories,
    marketplace_categories: input.marketplaceCategories,
    pricing: summary.pricing,
    sku_notes: input.skuNotes,
  };

  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(catalogueInsightsSchema) },
    system: SUMMARY_SYSTEM,
    messages: [{ role: "user", content: `Catalogue analysis (JSON):\n${JSON.stringify(payload)}` }],
  });

  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to summarise this catalogue.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer.");
  return { model: response.model, insights: response.parsed_output };
}
