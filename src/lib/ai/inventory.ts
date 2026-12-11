import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiStepError, CLAUDE_ANALYSIS_MODEL, getClaude } from "./claude";

// The AI half of the Inventory & Warehouse agent: Claude reads the numbers
// worked out in plain code (stock by place, ageing, days of cover, forecast,
// reorder and FBA plans, reconciliation) and writes the summary and the
// recommendations. It never calculates a quantity itself. Bump PROMPT_VERSION
// whenever the prompt or schema changes.
export const PROMPT_VERSION = "inv-v1";

export const inventoryReportSchema = z.object({
  headline: z.string().describe("One sentence: the state of this brand's stock and the single most urgent move"),
  health: z.enum(["good", "watch", "at_risk", "critical", "unclear"]).describe("unclear when there is no sales history or no stock report"),
  summary: z.array(z.string()).describe("3 to 5 key findings, each one sentence with the numbers given"),
  actions: z
    .array(
      z.object({
        sku: z.string(),
        action: z.enum(["reorder", "send_to_fba", "send_to_flipkart", "clear_aged_stock", "pause_reorders", "recount", "add_data", "review"]),
        urgency: z.enum(["today", "this_week", "this_month"]),
        note: z.string().describe("One or two sentences: what to do and why, quoting the given quantities and dates only"),
      }),
    )
    .describe("Up to 15 SKUs that most need action, most urgent first. Skip SKUs that need nothing."),
  reorder_plan: z.string().describe("Two or three sentences on supplier orders this cycle: how many SKUs and units, using the given numbers only"),
  risks: z.array(z.string()).describe("1 to 4 risks: stock-outs, aged stock and its fees, cash tied up in overstock, count mismatches"),
  data_gaps: z.array(z.string()).describe("Missing or old data that limits this report (no sales history, old stock reports, no costs). Empty if none."),
});
export type InventoryReport = z.infer<typeof inventoryReportSchema>;

const SYSTEM = `You are the Inventory & Warehouse agent at ElevanX, an e-commerce accelerator for Indian D2C brands selling on Amazon.in, Flipkart and their own website.

You receive a brand's inventory analysis. Every number in it was worked out by code from stock reports and sales history the team uploaded: units by place (Amazon FBA, Flipkart warehouse, own warehouse), stock age, forecast daily sales, days of cover, stock-out dates, supplier reorder quantities, units to send to Amazon FBA or Flipkart, and warehouse count differences. Write a short inventory summary and action list the ElevanX team can act on this week.

Rules:
- Never calculate or invent quantities, dates, sales, forecasts or money amounts. Quote only the numbers given. If a point would need data you don't have, say so in data_gaps.
- The forecast is a simple rule (60% of the last 4 weeks' daily average plus 40% of the last 12 weeks'), not a prediction of festivals or promotions. Mention once in risks if a sale season could change demand.
- Reorder and send-to-FBA quantities come from fixed rules using the brand's lead time and cover settings. Explain them; do not change them.
- Stock older than 180 days may attract marketplace aged-inventory fees; don't quote fee amounts.
- Write for a non-technical brand manager: short, plain sentences, Indian English, numbers like 1,250 units and rupee amounts like ₹45,000.`;

export async function writeInventoryReport(payload: unknown) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");

  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(inventoryReportSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: `Inventory analysis (JSON):\n${JSON.stringify(payload)}` }],
  });

  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to write this report.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer.");
  return { model: response.model, report: response.parsed_output };
}
