import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiStepError, CLAUDE_ANALYSIS_MODEL, getClaude } from "./claude";

// The AI half of the Pricing & Market Intelligence agent: Claude reads the
// numbers worked out in plain code (fees, margins, competitor prices,
// recommended prices) and writes the competitive positioning report.
// It never calculates a price or margin itself. Bump PROMPT_VERSION whenever
// the prompt or schema changes.
export const PROMPT_VERSION = "pr-v1";

export const positioningReportSchema = z.object({
  headline: z.string().describe("One sentence: where this brand's prices sit in the market and the single most important pricing move"),
  positioning: z.object({
    stance: z.enum(["premium", "mid_market", "value", "mixed", "unclear"]).describe("unclear when there are too few competitor prices to say"),
    explanation: z.string().describe("Two or three sentences quoting the numbers given"),
  }),
  summary: z.array(z.string()).describe("3 to 5 key findings, each one sentence with the numbers given"),
  sku_actions: z
    .array(
      z.object({
        sku: z.string(),
        action: z.enum(["raise_price", "lower_price", "keep_price", "cut_costs", "add_data", "review"]),
        note: z.string().describe("One or two sentences: what to do and why, using the given numbers only"),
      }),
    )
    .describe("Up to 15 SKUs that most need attention, most urgent first. Skip SKUs that need nothing."),
  opportunities: z.array(z.string()).describe("2 to 4 pricing or positioning opportunities"),
  risks: z.array(z.string()).describe("1 to 4 risks, e.g. loss-making SKUs, prices far above the market, fee cliffs"),
  data_gaps: z.array(z.string()).describe("Missing data that limits this report (costs, competitor prices, weights). Empty if none."),
});
export type PositioningReport = z.infer<typeof positioningReportSchema>;

const SYSTEM = `You are the Pricing & Market Intelligence agent at ElevanX, an e-commerce accelerator for Indian D2C brands selling on Amazon.in and Flipkart.

You receive a brand's pricing analysis. Every number in it was worked out by code: marketplace fees, GST, profit and margin per SKU, competitor price statistics (entered by the team, not scraped), and a recommended selling price per marketplace. Write a competitive positioning report the ElevanX team can act on this week.

Rules:
- Never calculate or invent prices, margins, fees, sales, demand or market share. Quote only the numbers given. If a point would need data you don't have, say so in data_gaps.
- The fee rates may be assumptions (fee_rates_checked=false). If so, say once in risks that margins depend on unverified fee rates.
- Competitor prices are a small sample typed in by the team: describe them as "the competitor prices entered", not as the whole market.
- Recommended prices come from a fixed rule: the highest price at or below the competitor median that keeps the target margin, or the lowest price that keeps it. Explain them; do not change them.
- Write for a non-technical brand manager: short, plain sentences, Indian English, rupee amounts like ₹1,299.`;

export async function writePositioningReport(payload: unknown) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");

  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(positioningReportSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: `Pricing analysis (JSON):\n${JSON.stringify(payload)}` }],
  });

  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to write this report.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer.");
  return { model: response.model, report: response.parsed_output };
}
