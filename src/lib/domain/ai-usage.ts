// Estimated Claude API cost per call, from the token counts the API returns.
// List prices in US dollars per million tokens (Claude API, December 2026).
// They are estimates for tracking spend per client, not an invoice: check
// the Claude Console for the real bill.

type Price = { input: number; output: number; cacheRead: number };

export const MODEL_PRICES: Record<string, Price> = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

/** Used for a model not in the table, so spend is never under-counted. */
const FALLBACK_PRICE = MODEL_PRICES["claude-opus-5-5"];
/** Writing to the prompt cache costs 1.25x the input price. */
const CACHE_WRITE_FACTOR = 1.25;
/** Web search: $10 per 1,000 searches. */
const WEB_SEARCH_USD = 0.01;

export type TokenUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearches: number;
};

export function priceOf(model: string): Price {
  if (MODEL_PRICES[model]) return MODEL_PRICES[model];
  // Dated or suffixed ids such as "claude-opus-5-5-fast" fall back to their family.
  const known = Object.keys(MODEL_PRICES)
    .sort((a, b) => b.length - a.length)
    .find((k) => model.startsWith(k));
  return known ? MODEL_PRICES[known] : FALLBACK_PRICE;
}

/** Estimated cost in US dollars, rounded to 6 decimals. */
export function estimateCostUsd(u: TokenUsage): number {
  const p = priceOf(u.model);
  const usd =
    (u.inputTokens * p.input + u.outputTokens * p.output + u.cacheReadTokens * p.cacheRead + u.cacheWriteTokens * p.input * CACHE_WRITE_FACTOR) / 1_000_000 +
    u.webSearches * WEB_SEARCH_USD;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);

/** Reads model and usage from a Messages API response body. Null when it isn't one. */
export function usageFromResponse(body: unknown): TokenUsage | null {
  if (!body || typeof body !== "object") return null;
  const b = body as { type?: unknown; model?: unknown; usage?: Record<string, unknown> | null };
  if (b.type !== "message" || typeof b.model !== "string" || !b.usage || typeof b.usage !== "object") return null;
  const u = b.usage;
  const server = (u.server_tool_use ?? null) as Record<string, unknown> | null;
  return {
    model: b.model.slice(0, 80),
    inputTokens: n(u.input_tokens),
    outputTokens: n(u.output_tokens),
    cacheReadTokens: n(u.cache_read_input_tokens),
    cacheWriteTokens: n(u.cache_creation_input_tokens),
    webSearches: n(server?.web_search_requests),
  };
}

export const AGENT_LABELS: Record<string, string> = {
  "brand-audit": "Brand health audit",
  "launch-audit": "Launch readiness audit",
  "product-intelligence": "Product intelligence",
  "listing-content": "Listing content",
  pricing: "Pricing intelligence",
  inventory: "Inventory",
  ads: "Ads & performance",
  "marketplace-performance": "Marketplace performance",
  "market-research": "Market research",
  "creative-intelligence": "Creative intelligence",
  sales: "Sales pipeline",
  "client-onboarding": "Client onboarding",
  other: "Other",
};

export const agentLabel = (slug: string) => AGENT_LABELS[slug] ?? slug;

export function formatUsd(usd: number) {
  if (usd > 0 && usd < 0.01) return "< $0.01";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 }).format(usd);
}
