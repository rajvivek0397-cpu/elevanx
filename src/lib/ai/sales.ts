import "server-only";
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiStepError, CLAUDE_ANALYSIS_MODEL, getClaude } from "./claude";
import { ELEVANX_OFFER } from "@/lib/domain/sales";
import type { FindBrandsInput, SuggestedProspect } from "@/lib/validation/sales";

// The AI half of the Sales agent:
// 1. Finding prospects: Claude searches the web for Indian brands in a
//    category that don't seem to sell online yet. Only pages Claude cites are
//    kept as sources, and every suggestion is shown as an estimate for the
//    team to check before adding it.
// 2. Cold emails: Claude writes a short first email and follow-ups from the
//    prospect's details, its online presence check and its personalised
//    audit. Nothing is sent: the team copies the email into their own mailbox.

type WebSource = { id: number; title: string; url: string };

const FIND_SYSTEM = `You help the sales team of ElevanX, an e-commerce accelerator that takes Indian brands online (Amazon.in, Flipkart, Myntra, Nykaa, Meesho, quick commerce and their own website).

Search the web for real Indian brands, manufacturers or retailers in the requested category (and region, if given) that do NOT appear to sell online yet, or sell online only a little. Good signs: a brochure website with no shop or cart, "dealer enquiry" or "contact for price" pages, strong offline retail or distributor presence, trade fair or directory listings, no results for the brand on Amazon.in or Flipkart.

For each brand write one line: the brand name, its website if you found one, the city, and why it looks like it doesn't sell online. Back every line with a cited source. Only use public pages. Never guess a website address, a person's name, an email or a phone number. Prefer small and mid-sized brands over famous ones. If you are unsure whether a brand sells online, say so.`;

const PARSE_SYSTEM = `Turn the research notes into a list of prospect brands. Use only brands named in the notes, with the website, city and reason given there. Put the numbers of the sources that back each brand in source_ids. Leave website_url null when the notes don't give one. Never invent details.`;

const suggestionsSchema = z.object({
  prospects: z.array(
    z.object({
      company_name: z.string(),
      website_url: z.string().nullable().describe("Full https:// address from the notes, or null."),
      category: z.string().nullable(),
      city: z.string().nullable(),
      why: z.string().describe("One or two sentences on why the brand looks like it doesn't sell online yet."),
      source_ids: z.array(z.number().int()),
    }),
  ),
});

async function searchWeb(system: string, prompt: string, maxUses: number): Promise<{ notes: string; sources: WebSource[] }> {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured. Add ANTHROPIC_API_KEY to the server settings.");
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  const content: Anthropic.Beta.BetaContentBlock[] = [];
  // A long search turn can pause; continue it a few times at most.
  for (let turn = 0; turn < 4; turn++) {
    const response = await claude.beta.messages.create(
      {
        model: CLAUDE_ANALYSIS_MODEL,
        max_tokens: 12000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium" },
        system,
        tools: [{ type: "web_search_20260318", name: "web_search", max_uses: maxUses, user_location: { type: "approximate", country: "IN" } }],
        messages,
      },
      { timeout: 240_000 },
    );
    if (response.stop_reason === "refusal") throw new AiStepError("Claude declined this search.");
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
  return { notes: notes.trim().slice(0, 30_000), sources: sources.slice(0, 60) };
}

const httpUrl = (v: string | null) => {
  if (!v) return null;
  try {
    const u = new URL(v.trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString().slice(0, 300) : null;
  } catch {
    return null;
  }
};

/** Claude's web search for brands that don't sell online. Every result is an estimate with its sources. */
export async function findBrandsOnWeb(input: FindBrandsInput, alreadyKnown: string[]): Promise<{ prospects: SuggestedProspect[]; model: string }> {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured. Add ANTHROPIC_API_KEY to the server settings.");
  const prompt = [
    `Category: ${input.category}`,
    input.region ? `Region: ${input.region}` : "Region: anywhere in India",
    `Find up to ${input.count} brands.`,
    input.notes ? `Also: ${input.notes}` : null,
    alreadyKnown.length ? `Skip these, they are already in the pipeline: ${alreadyKnown.slice(0, 200).join(", ")}` : null,
  ]
    .filter(Boolean)
    .join("\n");
  const web = await searchWeb(FIND_SYSTEM, prompt, 8);
  if (!web.notes) throw new AiStepError("Claude's web search found nothing. Try a broader category or region.");

  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(suggestionsSchema) },
    system: PARSE_SYSTEM,
    messages: [
      {
        role: "user",
        content: `Research notes (numbers in brackets are source ids):\n${web.notes}\n\nSources:\n${web.sources.map((s) => `[${s.id}] ${s.title} - ${s.url}`).join("\n") || "(none)"}`,
      },
    ],
  });
  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined this search.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer. Try again.");

  const byId = new Map(web.sources.map((s) => [s.id, s.url]));
  const known = new Set(alreadyKnown.map((n) => n.toLowerCase().trim()));
  const seen = new Set<string>();
  const prospects: SuggestedProspect[] = [];
  for (const p of response.parsed_output.prospects) {
    const name = p.company_name.trim().slice(0, 120);
    const key = name.toLowerCase();
    if (name.length < 2 || known.has(key) || seen.has(key)) continue;
    const urls = p.source_ids.map((id) => byId.get(id)).filter((u): u is string => !!u);
    // A suggestion with no cited source isn't kept.
    if (!urls.length) continue;
    seen.add(key);
    prospects.push({
      company_name: name,
      website_url: httpUrl(p.website_url),
      category: p.category?.trim().slice(0, 80) || input.category.slice(0, 80),
      city: p.city?.trim().slice(0, 80) || null,
      why: p.why.trim().slice(0, 1500),
      source_urls: [...new Set(urls)].slice(0, 10),
    });
    if (prospects.length >= input.count) break;
  }
  return { prospects, model: response.model };
}

// ---------------------------------------------------------------------------
// Cold email and follow-ups
// ---------------------------------------------------------------------------

const EMAIL_SYSTEM = `You write cold emails for ElevanX, an e-commerce accelerator that helps Indian brands sell online. What ElevanX does:
${ELEVANX_OFFER.map((o) => `- ${o}`).join("\n")}

You receive one prospect brand: its details, an online presence check measured from its website, and (when available) a personalised audit of its website with scores, findings and top fixes. Write a first email and the follow-ups asked for.

Rules:
- Personal and specific: mention one to three concrete things from the presence check or the audit (for example "your website has no shop" or "your product pages have one photo each"). Never invent facts, numbers, sales figures, revenue, competitors, clients or results. Do not promise results or quote prices.
- If the brand doesn't sell online, the angle is the opportunity of selling online (own website and marketplaces). If it already sells online, the angle is the gaps found in the audit.
- Short: the first email under 150 words, follow-ups under 90 words. Plain, friendly Indian business English. No hype, no emojis, no "I hope this email finds you well".
- One clear, low-effort ask: a 15-minute call, or offer to send the free audit report.
- Each follow-up adds something new (another finding, a quick tip they can use today, or a simple question). Never guilt-trip.
- End every email with the sender's name and role, then "ElevanX". Add one short line at the end of the first email saying they can reply "not interested" and you won't email again.
- Address the contact by first name when given, otherwise use "Hi there" or the team name.
- Subjects: short, lower-key, no clickbait, no ALL CAPS.`;

const emailsSchema = z.object({
  emails: z.array(
    z.object({
      step: z.number().int().describe("1 for the first email, 2 and up for follow-ups."),
      subject: z.string(),
      body: z.string().describe("Plain text with line breaks. No markdown."),
      wait_days: z.number().int().describe("Days to wait after the previous email. 0 for the first email; usually 3 then 5 or 7 for follow-ups."),
    }),
  ),
});
export type DraftedEmail = z.infer<typeof emailsSchema>["emails"][number];

export async function writeSalesEmails(payload: unknown, followUps: number): Promise<{ emails: DraftedEmail[]; model: string }> {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured. Add ANTHROPIC_API_KEY to the server settings.");
  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 6000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(emailsSchema) },
    system: EMAIL_SYSTEM,
    messages: [
      {
        role: "user",
        content: `Prospect (JSON):\n${JSON.stringify(payload)}\n\nWrite the first email and ${followUps} follow-up${followUps === 1 ? "" : "s"} (${followUps + 1} emails in all).`,
      },
    ],
  });
  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to write this email.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output?.emails.length) throw new AiStepError("Claude returned no emails. Try again.");

  const emails = response.parsed_output.emails
    .sort((a, b) => a.step - b.step)
    .slice(0, followUps + 1)
    .map((e, i) => ({
      step: i + 1,
      subject: e.subject.trim().slice(0, 200) || "Selling online",
      body: e.body.trim().slice(0, 6000),
      wait_days: i === 0 ? 0 : Math.min(30, Math.max(1, Math.round(e.wait_days || 3))),
    }))
    .filter((e) => e.body.length > 0);
  return { emails, model: response.model };
}
