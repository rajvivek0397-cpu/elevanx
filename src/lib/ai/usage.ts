import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import { estimateCostUsd, usageFromResponse, type TokenUsage } from "@/lib/domain/ai-usage";

// Tracks Claude API spend per client. Every Anthropic client in the app is
// built with trackingFetch, which reads the token counts from each response.
// Code that calls an agent wraps the call in withAiUsage(...) to say which
// organization, brand and agent the spend belongs to; when the call ends,
// the counted usage is written to usage_logs. Logging never breaks an
// agent run: a failure is only printed to the server log.

type UsageScope = {
  supabase: ServerSupabase;
  ws: Workspace;
  brandId: string | null;
  agent: string;
  calls: Promise<TokenUsage | null>[];
};

const scope = new AsyncLocalStorage<UsageScope>();

/** fetch for the Anthropic SDK: passes every request through and notes the usage of each answer. */
export const trackingFetch: typeof fetch = async (input, init) => {
  const res = await fetch(input, init);
  const current = scope.getStore();
  if (current && res.ok && (res.headers.get("content-type") ?? "").includes("application/json")) {
    current.calls.push(
      res
        .clone()
        .json()
        .then(usageFromResponse)
        .catch(() => null),
    );
  }
  return res;
};

/** Runs an agent step and records its Claude API usage against the brand (or the agency when brandId is null). */
export async function withAiUsage<T>(ctx: { supabase: ServerSupabase; ws: Workspace; brandId: string | null; agent: string }, run: () => Promise<T>): Promise<T> {
  const current: UsageScope = { ...ctx, calls: [] };
  try {
    return await scope.run(current, run);
  } finally {
    await saveUsage(current);
  }
}

async function saveUsage(s: UsageScope) {
  try {
    const usages = (await Promise.all(s.calls)).filter((u): u is TokenUsage => u !== null);
    if (!usages.length) return;
    const rows = usages.map((u) => ({
      organization_id: s.ws.organization.id,
      brand_id: s.brandId,
      agent: s.agent.slice(0, 60),
      model: u.model,
      input_tokens: u.inputTokens,
      output_tokens: u.outputTokens,
      cache_read_tokens: u.cacheReadTokens,
      cache_write_tokens: u.cacheWriteTokens,
      web_searches: u.webSearches,
      cost_usd: estimateCostUsd(u),
      user_id: s.ws.user.id,
    }));
    const { error } = await s.supabase.from("usage_logs").insert(rows);
    if (error) console.error("[usage_logs]", error.code, error.message);
  } catch (err) {
    console.error("[usage_logs]", err);
  }
}
