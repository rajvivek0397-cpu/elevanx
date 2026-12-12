import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiStepError, CLAUDE_ANALYSIS_MODEL, getClaude } from "./claude";

// The AI half of the Client Onboarding agent: Claude reads the onboarding
// checklist (worked out in plain code) and writes the message that asks the
// client for exactly what is still missing, plus the team's next steps. It
// never decides what is missing itself. Bump PROMPT_VERSION whenever the
// prompt or schema changes.
export const PROMPT_VERSION = "onb-v1";

export const clientRequestSchema = z.object({
  headline: z.string().describe("One sentence for the ElevanX team: how far onboarding is and the single biggest gap"),
  stage: z.enum(["just_started", "collecting", "almost_ready", "ready"]).describe("ready only when nothing is outstanding"),
  email_subject: z.string().describe("Subject line for the email to the client, under 80 characters"),
  email_body: z
    .string()
    .describe(
      "Plain-text email to the client's main contact. Warm greeting by first name if known, one line on why the items are needed, a numbered list of every outstanding item grouped by topic with how to send it, the no-passwords line, and a sign-off from 'The ElevanX team'. No placeholders other than [Your name] in the sign-off.",
    ),
  whatsapp: z.string().describe("A short WhatsApp version of the same request, under 700 characters, with a short numbered list"),
  team_next_steps: z.array(z.string()).describe("2 to 5 next steps for the ElevanX team, each one sentence, most important first"),
});
export type ClientRequest = z.infer<typeof clientRequestSchema>;

const SYSTEM = `You are the Client Onboarding agent at ElevanX, an e-commerce accelerator that helps Indian brands sell on Amazon.in, Flipkart, other marketplaces and their own website.

You receive a new client's onboarding checklist. Code has already worked out what has been collected and what is still outstanding. Write the request to the client and the team's next steps.

Rules:
- Ask only for the items in "outstanding". Never add requests of your own, and never say something is missing when it is not in that list. If nothing is outstanding, write a short thank-you email confirming everything is in, and set stage to ready.
- Never ask for passwords, OTPs, PINs, API secrets or bank logins. For marketplace access, ask the brand to add the ElevanX team as a user from the account's user permissions or user management settings. Include one line saying ElevanX will never ask for passwords.
- Explain how to send files in plain terms: SKU sheet and costs as Excel or CSV, photos as JPG or PNG named by SKU, reports downloaded from Seller Central or Seller Hub. Do not invent menu paths you are unsure of.
- Do not invent dates, deadlines, prices, fees or promises. Do not mention internal tools, agent names or this checklist.
- Write for a busy, non-technical business owner: short, friendly sentences in Indian English.`;

export async function writeClientRequest(payload: unknown) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");

  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(clientRequestSchema) },
    system: SYSTEM,
    messages: [{ role: "user", content: `Onboarding checklist (JSON):\n${JSON.stringify(payload)}` }],
  });

  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to write this message.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer.");
  return { model: response.model, request: response.parsed_output };
}
