import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { trackingFetch } from "./usage";

// Shared Claude API client for every ElevanX agent.
// The key is read on the server only (never NEXT_PUBLIC_) and is optional:
// without it the rule-based parts of each agent still work and the AI steps
// say they're switched off.

/** Cheaper, fast model: extraction and categorisation of products in batches. */
export const CLAUDE_FAST_MODEL = "claude-haiku-5-5";
/** Stronger model: catalogue-level analysis and recommendations. */
export const CLAUDE_ANALYSIS_MODEL = "claude-opus-5-5";

let client: Anthropic | null = null;

export function isClaudeConfigured() {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

/** The Claude client, or null when ANTHROPIC_API_KEY isn't set. */
export function getClaude(): Anthropic | null {
  if (!isClaudeConfigured()) return null;
  client ??= new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 120_000, fetch: trackingFetch });
  return client;
}

/** An AI failure whose message is safe to show an admin (refusal, cut-off answer...). */
export class AiStepError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiStepError";
  }
}

/** Turns an SDK error into a short message that's safe to show an admin. */
export function describeClaudeError(err: unknown): string {
  if (err instanceof AiStepError) return err.message;
  if (err instanceof Anthropic.AuthenticationError) return "The Claude API key was rejected. Check ANTHROPIC_API_KEY.";
  if (err instanceof Anthropic.PermissionDeniedError) return "This Claude API key can't use the model. Check the key's workspace.";
  if (err instanceof Anthropic.RateLimitError) return "Claude is rate-limiting requests. Wait a minute and continue.";
  if (err instanceof Anthropic.BadRequestError) {
    if (/credit balance/i.test(err.message)) return "The Claude API account is out of credit. Add credit in the Claude Console.";
    return "Claude rejected the request.";
  }
  if (err instanceof Anthropic.APIConnectionError) return "Couldn't reach the Claude API. Try again.";
  if (err instanceof Anthropic.APIError) return `Claude API error (${err.status ?? "unknown"}). Try again.`;
  return "The AI step failed. Try again.";
}
