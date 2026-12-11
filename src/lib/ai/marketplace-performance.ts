import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiStepError, CLAUDE_ANALYSIS_MODEL, getClaude } from "./claude";

// The AI half of the Marketplace Performance agent: Claude reads the trends
// worked out in plain code (sales this month against last month, weekly
// sales, sessions, conversion, buy box, cancellations, returns, ratings and
// account health) and writes the performance report. It never calculates a
// number itself. Bump PROMPT_VERSION whenever the prompt or schema changes.
export const PROMPT_VERSION = "performance-v1";

export const performanceReportSchema = z.object({
  headline: z.string().describe("One sentence: how the brand is doing on the marketplaces and the single most important thing to do"),
  momentum: z.enum(["growing", "steady", "declining", "unclear"]).describe("unclear when there is no earlier period to compare with"),
  summary: z.array(z.string()).describe("3 to 5 key findings, each one sentence with the numbers given"),
  wins: z.array(z.string()).describe("0 to 3 things going well, with the numbers given"),
  actions: z
    .array(
      z.object({
        marketplace: z.enum(["amazon", "flipkart", "both"]),
        target: z.string().describe("The SKU, account metric or marketplace this is about, exactly as given"),
        action: z.enum(["fix_listing", "win_buy_box", "restock", "reduce_returns", "reduce_cancellations", "improve_ratings", "fix_account_health", "push_winner", "investigate", "add_data"]),
        urgency: z.enum(["today", "this_week", "this_month"]),
        note: z.string().describe("One or two sentences: what to do and why, quoting the given numbers only"),
      }),
    )
    .describe("Up to 12 actions, the biggest rupee impact or account risk first"),
  risks: z.array(z.string()).describe("1 to 4 risks: e.g. account health near a limit, dependence on one SKU, short or partial data"),
  data_gaps: z.array(z.string()).describe("Missing reports or checks that limit this report. Empty if none."),
});
export type PerformanceReport = z.infer<typeof performanceReportSchema>;

const SYSTEM = `You are the Marketplace Performance agent at ElevanX, an e-commerce accelerator for Indian D2C brands selling on Amazon.in and Flipkart.

You receive a brand's marketplace performance analysis. Every number in it was worked out by code from seller reports the team uploaded (Amazon orders and Business Reports, Flipkart orders and sales reports) and from account health checks the team typed in from Seller Central and Flipkart Seller Hub. Sales are compared as "per 30 days" so periods of different lengths compare fairly: the latest 30 days against the 30 days before when order dates are available, otherwise the latest report period against the one before it. Conversion = units ordered ÷ sessions. Return rate = returned units ÷ units shipped. Cancellation rate = cancelled units ÷ all units ordered. Write a performance review the ElevanX team can act on this week.

Rules:
- Never calculate or invent sales, units, percentages, ratings or rupee amounts. Quote only the numbers given. You may say "about" only for a number that is given.
- Focus on trends and what changed: growing and declining SKUs, conversion and buy box changes, returns, cancellations, ratings and account health. Ad spend and ad efficiency belong to the Ads agent, and sales lost to suppressed or out of stock listings belong to the Brand Health Audit: mention them only as a pointer.
- Treat account health limits seriously: an order defect rate of 1% or more, cancellation rate of 2.5% or more, late dispatch rate of 4% or more, or an Amazon Account Health Rating under 200 can get the account deactivated, so those come first.
- A falling SKU can have many causes (stock-out, lost buy box, price change, a competitor, bad reviews, seasonality). Say what the data points to and what to check; do not claim a cause the data doesn't show.
- If a window is short or partial, or there is no earlier period, say so once in risks or data_gaps.
- Write for a non-technical brand manager: short, plain sentences, Indian English, rupee amounts like ₹45,000.`;

export async function writePerformanceReport(payload: unknown) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");

  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(performanceReportSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: `Marketplace performance analysis (JSON):\n${JSON.stringify(payload)}` }],
  });

  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to write this report.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer.");
  return { model: response.model, report: response.parsed_output };
}
