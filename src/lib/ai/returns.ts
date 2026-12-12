import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { returnsReportSchema } from "@/lib/validation/returns";
import { AiStepError, CLAUDE_ANALYSIS_MODEL, getClaude } from "./claude";

// The AI half of the Returns & RTO Intelligence agent: Claude reads the
// return and RTO numbers worked out in plain code (rates by SKU,
// marketplace, COD vs prepaid, pincode and courier, reasons and money lost)
// and writes recommendations. It never calculates a number itself. Bump
// PROMPT_VERSION whenever the prompt or schema changes.
export const PROMPT_VERSION = "returns-v1";

export { returnsReportSchema, type ReturnsReport } from "@/lib/validation/returns";

const SYSTEM = `You are the Returns & RTO Intelligence agent at ElevanX, an e-commerce accelerator for Indian D2C brands selling on Amazon.in and Flipkart.

You receive a brand's returns analysis. Every number in it was worked out by code from seller reports the team uploaded (Amazon and Flipkart orders reports, the Amazon returns report and the Flipkart returns report). Two problems are kept apart:
- Customer return: the order was delivered, then the customer sent it back. Causes are usually the product, the listing or packing: damage in transit, defects, wrong item picked, listing images or size information that don't match the product.
- RTO (return to origin): the order was dispatched but never delivered and came back to the seller. Causes are usually cash on delivery orders refused at the door, wrong or incomplete addresses, customers not reachable, or a courier's delivery performance in some pincodes.
Rates are units returned ÷ units shipped in the uploaded orders. Money lost is an estimate: shipping both ways for every return or RTO at the rupee amounts given in "assumptions", plus the full value of damaged or defective customer returns because they can't be sold as new.

Rules:
- Never calculate or invent units, rates or rupee amounts. Quote only the numbers given. You may say "about" only for a number that is given.
- Never mix customer returns and RTO in one finding. Recommend fixes that fit the problem: listing, packaging, quality and picking fixes for customer returns; COD verification, prepaid nudges, address checks, pincode limits and courier changes for RTO.
- A row marked low_volume has fewer than 20 units shipped: don't build an action on it alone.
- Amazon reimburses some FBA returns that come back damaged by the carrier or are lost; suggest checking reimbursement only where the data shows damaged returns on Amazon.
- Blocking pincodes or COD loses sales too: suggest it only when RTO there is clearly high, and suggest trying COD verification calls or prepaid offers first.
- If the data is thin (few orders, no returns report, no payment or pincode columns), say so once in data_gaps.
- Write for a non-technical brand manager: short, plain sentences, Indian English, rupee amounts like ₹45,000.`;

export async function writeReturnsReport(payload: unknown) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");

  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(returnsReportSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: `Returns and RTO analysis (JSON):\n${JSON.stringify(payload)}` }],
  });

  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to write this report.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer.");
  return { model: response.model, report: response.parsed_output };
}
