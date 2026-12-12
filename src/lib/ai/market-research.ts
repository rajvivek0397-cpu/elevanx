import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiStepError, CLAUDE_ANALYSIS_MODEL, getClaude } from "./claude";

// The AI half of the Market Research agent, in two steps:
// 1. Optional web research: Claude searches the web for the brand's category
//    on its target Indian marketplaces and writes research notes. Only pages
//    Claude cites are kept as sources, with their links.
// 2. The report: Claude reads the numbers worked out in plain code (price
//    bands, competitor shortlist, search terms) plus the research notes, and
//    writes the landscape summary, competitor shortlist and opportunity notes.
//    Every point says where it comes from: the uploaded data, a numbered web
//    source, or Claude's own estimate.
// Bump PROMPT_VERSION whenever a prompt or the schema changes.
export const PROMPT_VERSION = "market-research-v1";

const basis = z
  .enum(["data", "web", "estimate"])
  .describe("data = the numbers given from uploaded files or ElevanX; web = a numbered web source; estimate = your own general knowledge, not checked");

export const marketResearchReportSchema = z.object({
  headline: z.string().describe("One sentence: what this market looks like for the brand and the single best opening"),
  demand: z.enum(["high", "medium", "low", "unclear"]).describe("Category demand on the target marketplaces"),
  competition: z.enum(["crowded", "moderate", "open", "unclear"]).describe("How hard it is for a new brand to win visibility"),
  landscape: z
    .array(z.object({ point: z.string().describe("One or two sentences"), basis, source_ids: z.array(z.number().int()).describe("Web source numbers for basis = web, else empty") }))
    .describe("4 to 7 points: category demand, price bands, who leads, what shoppers look for, marketplace differences"),
  price_positioning: z.string().describe("One or two sentences: where the brand's prices sit and the price band to aim for, quoting numbers only from the data or a web source"),
  competitors: z
    .array(
      z.object({
        name: z.string().describe("Competitor brand, exactly as given in the data or the source"),
        marketplaces: z.array(z.string()).describe("Marketplace names where it competes"),
        why_it_matters: z.string().describe("One sentence: why this brand is on the shortlist"),
        strength: z.string().describe("What it does well"),
        gap: z.string().describe("A weakness or gap the brand could use, or 'Not known' when nothing supports one"),
        basis,
        source_ids: z.array(z.number().int()),
      }),
    )
    .describe("Up to 8 competitors, the most important first. Prefer competitors in the data."),
  opportunities: z
    .array(
      z.object({
        title: z.string().describe("Short title"),
        type: z.enum(["price_gap", "quality_gap", "underserved_keyword", "new_marketplace", "product_gap", "positioning", "content", "other"]),
        marketplace: z.string().describe("Marketplace name, or 'All'"),
        note: z.string().describe("Two or three sentences: what the opening is, the evidence, and the first step"),
        priority: z.enum(["high", "medium", "low"]),
        basis,
        source_ids: z.array(z.number().int()),
      }),
    )
    .describe("3 to 8 opportunity notes, highest priority first"),
  keywords_to_target: z.array(z.string()).describe("Up to 12 search terms to build listings and ads around, from the data where possible"),
  risks: z.array(z.string()).describe("1 to 4 risks: e.g. dominant incumbents, price wars, seasonality, thin data"),
  data_gaps: z.array(z.string()).describe("Files or checks that would make this research more reliable. Empty if none."),
});
export type MarketResearchReport = z.infer<typeof marketResearchReportSchema>;

export type WebSource = { id: number; title: string; url: string };

const RESEARCH_SYSTEM = `You are the Market Research agent at ElevanX, an e-commerce accelerator for Indian D2C brands.

Research the brand's product category on the Indian marketplaces you are given (Amazon.in, Flipkart, Myntra, Nykaa, Meesho, quick commerce apps like Blinkit, Zepto and Swiggy Instamart, and so on). Search the web for:
- category size and demand in India, growth and seasonality
- the leading brands and best-selling products in the category on those marketplaces, with typical prices
- what shoppers praise or complain about in reviews
- recent trends, new entrants, and gaps

Prefer recent sources (the last 18 months), Indian sources, marketplace pages and industry reports. Write concise research notes as plain text, one finding per line. Back every fact with a cited source. Say clearly when sources disagree or when you could not find something. Do not invent numbers.`;

const REPORT_SYSTEM = `You are the Market Research agent at ElevanX, an e-commerce accelerator for Indian D2C brands selling on Amazon.in, Flipkart, Myntra, Nykaa, Meesho and quick commerce apps.

You receive a research brief for one brand and a market analysis worked out by code from files the team uploaded (competitor listing exports, search term reports) and data already in ElevanX (the brand's catalogue prices, competitor prices from the Pricing agent, search terms from ad reports). You may also receive web research notes with numbered sources. Write a market research summary the ElevanX team can act on.

Rules:
- Mark every point with its basis: "data" when it comes from the numbers given, "web" when it comes from a numbered web source (list the numbers in source_ids), "estimate" when it is your own general knowledge. Never mark a point "data" or "web" unless it really comes from there.
- Never invent sales, revenue, market size, search volumes, prices or ratings. Quote numbers only from the data or a web source, and never calculate new ones. An estimate is a qualitative judgement, not a number.
- Competitor names in the shortlist come from the data first. Add a competitor from a web source or your knowledge only when the data has few, and mark its basis.
- Turn the given signals into opportunity notes where they hold up, with a concrete first step (e.g. a listing to build, a price band to launch at, a search term to target, a marketplace to add).
- Stick to the brand's category and target marketplaces. Respect the brand's price range if given.
- If data is thin (few or no uploaded files and no web research), say so in data_gaps and keep claims modest.
- Write for a non-technical brand manager: short, plain sentences, Indian English, rupee amounts like ₹1,499.`;

/** Step 1: web research with Claude's web search tool. Returns notes and the sources Claude cited. */
export async function researchOnWeb(brief: unknown): Promise<{ notes: string; sources: WebSource[] }> {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: `Research brief (JSON):\n${JSON.stringify(brief)}` }];
  const content: Anthropic.Beta.BetaContentBlock[] = [];
  // A long search turn can pause; continue it a few times at most.
  for (let turn = 0; turn < 4; turn++) {
    const response = await claude.beta.messages.create(
      {
        model: CLAUDE_ANALYSIS_MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        system: RESEARCH_SYSTEM,
        tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 8, user_location: { type: "approximate", country: "IN" } }],
        messages,
      },
      { timeout: 240_000 },
    );
    if (response.stop_reason === "refusal") throw new AiStepError("Claude declined the web research.");
    content.push(...response.content);
    if (response.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: response.content });
  }

  const sources: WebSource[] = [];
  const idOf = new Map<string, number>();
  let notes = "";
  for (const block of content) {
    if (block.type !== "text") continue;
    const ids: number[] = [];
    for (const c of block.citations ?? []) {
      if (c.type !== "web_search_result_location" || !/^https?:\/\//i.test(c.url)) continue;
      let id = idOf.get(c.url);
      if (id === undefined) {
        id = sources.length + 1;
        idOf.set(c.url, id);
        sources.push({ id, title: (c.title ?? c.url).slice(0, 200), url: c.url.slice(0, 1000) });
      }
      if (!ids.includes(id)) ids.push(id);
    }
    notes += block.text + (ids.length ? ` [${ids.join(", ")}]` : "");
  }
  return { notes: notes.trim().slice(0, 30_000), sources: sources.slice(0, 40) };
}

/** Step 2: the structured report. */
export async function writeMarketResearchReport(payload: unknown, web: { notes: string; sources: WebSource[] } | null) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");
  const parts = [`Market analysis (JSON):\n${JSON.stringify(payload)}`];
  if (web) {
    parts.push(`Web research notes (numbers in brackets are source ids):\n${web.notes || "(no notes)"}`);
    parts.push(`Web sources:\n${web.sources.map((s) => `[${s.id}] ${s.title} - ${s.url}`).join("\n") || "(none)"}`);
  } else {
    parts.push("No web research was done for this report: there are no web sources, so do not use basis = web.");
  }

  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(marketResearchReportSchema) },
    system: REPORT_SYSTEM,
    messages: [{ role: "user", content: parts.join("\n\n") }],
  });

  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to write this report.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer.");
  const report = response.parsed_output;
  // Drop source numbers that don't exist, and "web" claims with no web research.
  const valid = new Set((web?.sources ?? []).map((s) => s.id));
  const fix = <T extends { basis: "data" | "web" | "estimate"; source_ids: number[] }>(item: T): T => {
    const source_ids = item.source_ids.filter((id) => valid.has(id));
    return { ...item, source_ids, basis: item.basis === "web" && !source_ids.length ? "estimate" : item.basis };
  };
  return {
    model: response.model,
    report: { ...report, landscape: report.landscape.map(fix), competitors: report.competitors.map(fix), opportunities: report.opportunities.map(fix) },
  };
}
