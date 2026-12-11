import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiStepError, CLAUDE_ANALYSIS_MODEL, getClaude } from "./claude";

// The AI half of the Ads & Performance agent: Claude reads the numbers worked
// out in plain code (spend, sales, ACoS, ROAS, TACoS, wasted spend, search
// terms to negate or scale) and writes the recommendations. It never
// calculates a number itself. Bump PROMPT_VERSION whenever the prompt or
// schema changes.
export const PROMPT_VERSION = "ads-v1";

export const adsReportSchema = z.object({
  headline: z.string().describe("One sentence: how efficient this brand's ads are and the single most valuable change"),
  health: z.enum(["efficient", "watch", "wasting", "unclear"]).describe("unclear when there is too little ad data to judge"),
  summary: z.array(z.string()).describe("3 to 5 key findings, each one sentence with the numbers given"),
  actions: z
    .array(
      z.object({
        marketplace: z.enum(["amazon", "flipkart", "both"]),
        target: z.string().describe("The campaign, SKU or search term this is about, exactly as given"),
        action: z.enum(["add_negative", "lower_bid", "pause", "raise_bid", "increase_budget", "add_exact_keyword", "fix_listing", "add_data", "review"]),
        urgency: z.enum(["today", "this_week", "this_month"]),
        note: z.string().describe("One or two sentences: what to do and why, quoting the given numbers only"),
      }),
    )
    .describe("Up to 15 actions, the biggest rupee impact first"),
  budget_plan: z.string().describe("Two or three sentences on where to move budget: from wasted spend to what scales, using the given rupee amounts only"),
  risks: z.array(z.string()).describe("1 to 4 risks: e.g. cutting terms with little data, TACoS rising, dependence on ads, short reporting window"),
  data_gaps: z.array(z.string()).describe("Missing reports or settings that limit this report. Empty if none."),
});
export type AdsReport = z.infer<typeof adsReportSchema>;

const SYSTEM = `You are the Ads & Performance agent at ElevanX, an e-commerce accelerator for Indian D2C brands selling on Amazon.in and Flipkart.

You receive a brand's advertising analysis. Every number in it was worked out by code from Amazon Sponsored Products and Flipkart Ads reports the team uploaded: spend, ad sales, orders, ACoS (ad spend / ad sales), ROAS (ad sales / ad spend), TACoS (ad spend / all sales, when a total sales file was uploaded), CTR, CPC and conversion rate, per marketplace, campaign, advertised SKU and search term. Code has already sorted search terms into: add as negative (clicks or spend with no order), lower the bid (ACoS above target), and scale or add as an exact keyword (enough orders at a low ACoS), using the brand's own thresholds. Write recommendations the ElevanX team can act on in Seller Central and the Flipkart Ads console this week.

Rules:
- Never calculate or invent spend, sales, ACoS, ROAS, TACoS, orders, bids or savings. Quote only the numbers given. You may say "about" only for a number that is given.
- Follow the code's grouping of search terms. You may pick which ones matter most, but do not move a term from one group to another.
- Never suggest a specific bid amount in rupees; say raise or lower, and by how much only as a percentage range a seller would normally try (10 to 20%).
- Terms with few clicks can still convert: mention once in risks if negating could cut a term that had too little data.
- Ad sales are attributed by the marketplace (Amazon uses a 7-day window for Sponsored Products), so they include some orders that would have happened anyway.
- If a report is missing (search terms, advertised products, total sales), say what it would add in data_gaps.
- Write for a non-technical brand manager: short, plain sentences, Indian English, rupee amounts like ₹45,000.`;

export async function writeAdsReport(payload: unknown) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");

  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(adsReportSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: `Ads analysis (JSON):\n${JSON.stringify(payload)}` }],
  });

  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to write this report.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer.");
  return { model: response.model, report: response.parsed_output };
}
