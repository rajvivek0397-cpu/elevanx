import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiStepError, CLAUDE_FAST_MODEL, getClaude } from "./claude";
import { LIMITS, normaliseContent, type ListingContent, type ProductFacts } from "@/lib/domain/listing-content";

// The AI half of the Listing & Content agent: Claude writes marketplace copy
// from the product facts only. Bump PROMPT_VERSION whenever the prompt or
// schema changes so stored drafts aren't reused for the new version.
export const PROMPT_VERSION = "lc-v1";

const draftSchema = z.object({
  ref: z.string().describe("The product's ref, copied from the input"),
  amazon_title: z.string().describe(`Amazon.in title, under ${LIMITS.title} characters, starting with the brand name`),
  flipkart_title: z.string().describe(`Flipkart title, under ${LIMITS.title} characters`),
  bullets: z.array(z.string()).describe(`Exactly 5 bullet points, each under ${LIMITS.bullet} characters`),
  description: z.string().describe("Product description, 600 to 1500 characters, plain text, short paragraphs"),
  backend_keywords: z.array(z.string()).describe("Amazon backend search terms: lower-case words or short phrases not already in the title, all together under 240 bytes"),
  aplus_brief: z.object({
    headline: z.string(),
    modules: z
      .array(z.object({ heading: z.string(), copy: z.string(), image_idea: z.string().describe("What the designer should show in this module's image") }))
      .describe("3 to 5 A+ content modules"),
  }),
  facts_needed: z.array(z.string()).describe("Details that would make this listing stronger but are not in the data, e.g. 'Pack contents', 'Care instructions'. Empty if none."),
});

const batchSchema = z.object({ listings: z.array(draftSchema) });

const SYSTEM = `You are the Listing & Content agent at ElevanX, an e-commerce accelerator that lists Indian D2C brands on Amazon.in and Flipkart.

For each product you receive, write listing content a marketplace team can review and publish:
- amazon_title: Brand + product type + key feature + material/colour/size/pack, as the data allows. Under ${LIMITS.title} characters. Title Case. No promotional words (best, sale, offer, free, #1), no symbols like ! * $ ?, no prices.
- flipkart_title: Flipkart style: brand, product type and the key attributes, shorter and plainer than the Amazon title.
- bullets: exactly 5. Each starts with a short capitalised benefit phrase, then a colon, then the detail. Under ${LIMITS.bullet} characters each.
- description: what it is, who it's for, how to use it, what makes it useful. Plain text, short paragraphs, no HTML, no emojis.
- backend_keywords: search words shoppers would type that are not already in the title: synonyms, Hindi/Hinglish transliterations where common (e.g. "tiffin" for lunch box), use cases. No brand names of other companies, no ASINs, no repeated words.
- aplus_brief: a headline and 3 to 5 modules for a designer (heading, short copy, image idea).
- facts_needed: details a shopper would expect that the data doesn't give.

The most important rule: use ONLY facts present in the product data. Never invent sizes, quantities, weights, materials, ingredients, certifications, warranties, awards, ratings, test results, health or safety claims, or country of origin. If a detail is missing, write around it (describe the product type and use) and list it in facts_needed. Never mention prices, discounts or stock. Indian English spelling (colour, organise).

Return exactly one entry per input product, with the same ref.`;

/** Writes drafts for a few products. Keyed by ref, which the caller picks (SKUs can repeat in a sheet). */
export async function writeListingsBatch(brand: { name: string; category: string }, products: { ref: string; facts: ProductFacts }[]) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");

  const response = await claude.beta.messages.parse({
    model: CLAUDE_FAST_MODEL,
    max_tokens: 20000,
    output_config: { effort: "low", format: betaZodOutputFormat(batchSchema) },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: `Brand: ${brand.name} (${brand.category})\n\nProducts (JSON):\n${JSON.stringify(products.map((p) => ({ ref: p.ref, ...p.facts })))}`,
      },
    ],
  });

  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to write content for this batch.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try fewer SKUs at once.");
  const parsed = response.parsed_output;
  if (!parsed) throw new AiStepError("Claude returned an unreadable answer.");

  const wanted = new Set(products.map((p) => p.ref));
  const listings = new Map<string, ListingContent>();
  for (const l of parsed.listings) if (wanted.has(l.ref) && !listings.has(l.ref)) listings.set(l.ref, normaliseContent(l));
  return { model: response.model, listings };
}
