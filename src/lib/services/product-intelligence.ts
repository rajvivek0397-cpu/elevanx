import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import { createHash } from "node:crypto";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import {
  aiInputFor,
  analyzeSheet,
  attributeLabel,
  type CatalogueSummary,
  type Issue,
  type ProductDetails,
} from "@/lib/domain/product-intelligence";
import { INTELLIGENCE_AI_BATCH_SIZE } from "@/lib/domain/constants";
import type { IntelligenceUpload } from "@/lib/validation/product-intelligence";
import { describeClaudeError, isClaudeConfigured } from "@/lib/ai/claude";
import {
  PROMPT_VERSION,
  categoriseBatch,
  summariseCatalogue,
  type CatalogueInsights,
  type SkuInsight,
} from "@/lib/ai/product-intelligence";
import { ServiceError, toServiceError } from "./errors";

const hashFor = (details: ProductDetails, missing: string[]) =>
  createHash("sha256")
    .update(JSON.stringify({ v: PROMPT_VERSION, p: aiInputFor(details), m: missing }))
    .digest("hex");

async function getBrandForRun(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase
    .from("brands")
    .select("id, name, category, website_url")
    .eq("organization_id", ws.organization.id)
    .eq("id", brandId)
    .maybeSingle();
  if (error) throw toServiceError(error, "check the brand");
  if (!data) throw new ServiceError("That brand was not found in your organization.");
  return data;
}

/**
 * Runs the rule-based checks on an uploaded SKU sheet and stores the results.
 * No AI is used here; the AI step runs separately so it can be retried.
 */
export async function createIntelligenceRun(supabase: ServerSupabase, ws: Workspace, upload: IntelligenceUpload) {
  const brand = await getBrandForRun(supabase, ws, upload.brand_id);
  const { items, summary } = analyzeSheet(upload.rows, upload.headers);
  if (!items.length) throw new ServiceError("No products found. Each row needs at least a SKU or a product title.");

  const { data: run, error } = await supabase
    .from("product_intelligence_runs")
    .insert({
      organization_id: ws.organization.id,
      brand_id: brand.id,
      file_name: upload.file_name,
      sku_count: items.length,
      summary: summary as unknown as Json,
      created_by: ws.user.id,
    })
    .select("id")
    .single();
  if (error) throw toServiceError(error, "save the analysis");

  const rows = items.map((i) => {
    const attributes: Partial<ProductDetails> = { ...i.details };
    delete attributes.unparsed;
    return {
      organization_id: ws.organization.id,
      run_id: run.id,
      brand_id: brand.id,
      line: i.line,
      sku: i.details.sku.slice(0, 64),
      name: i.details.name.slice(0, 500),
      attributes: attributes as unknown as Json,
      completeness: i.completeness,
      readiness: i.readiness,
      missing: i.missing,
      issues: i.issues as unknown as Json,
      content_hash: hashFor(i.details, i.missing),
    };
  });
  for (let i = 0; i < rows.length; i += 250) {
    const { error: itemError } = await supabase.from("product_intelligence_items").insert(rows.slice(i, i + 250));
    if (itemError) {
      await supabase.from("product_intelligence_runs").delete().eq("id", run.id);
      throw toServiceError(itemError, "save the analysed products");
    }
  }
  return { id: run.id, brandName: brand.name, skuCount: items.length, averageReadiness: summary.averageReadiness };
}

export async function listIntelligenceRuns(supabase: ServerSupabase, ws: Workspace, opts: { brandId?: string; limit?: number } = {}) {
  let query = supabase
    .from("product_intelligence_runs")
    .select("id, brand_id, file_name, sku_count, status, summary, created_at, brands ( name )")
    .eq("organization_id", ws.organization.id)
    .order("created_at", { ascending: false })
    .limit(opts.limit ?? 50);
  if (opts.brandId) query = query.eq("brand_id", opts.brandId);
  const { data, error } = await query;
  if (error) throw toServiceError(error, "load product analyses");
  return data.map(({ summary, ...r }) => {
    const s = summary as unknown as Partial<CatalogueSummary>;
    return { ...r, averageReadiness: s.averageReadiness ?? null, readyToList: s.readyToList ?? null, critical: s.critical ?? null };
  });
}

export type IntelligenceItem = {
  id: string;
  line: number;
  sku: string;
  name: string;
  attributes: Omit<ProductDetails, "unparsed">;
  completeness: number;
  readiness: number;
  missing: string[];
  issues: Issue[];
  ai: SkuInsight | null;
};

export async function getIntelligenceRun(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data: run, error } = await supabase
    .from("product_intelligence_runs")
    .select("*, brands ( id, name, category )")
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the analysis");
  if (!run) return null;

  const { data: items, error: itemsError } = await supabase
    .from("product_intelligence_items")
    .select("id, line, sku, name, attributes, completeness, readiness, missing, issues, ai")
    .eq("organization_id", ws.organization.id)
    .eq("run_id", id)
    .order("line")
    .limit(1000);
  if (itemsError) throw toServiceError(itemsError, "load the analysed products");

  return {
    ...run,
    summary: run.summary as unknown as CatalogueSummary,
    insights: run.insights as unknown as CatalogueInsights | null,
    items: items as unknown as IntelligenceItem[],
  };
}

export type AiStepResult = { done: boolean; processed: number; remaining: number; stage: "products" | "summary" | "done" };

async function failRun(supabase: ServerSupabase, runId: string, message: string) {
  await supabase.from("product_intelligence_runs").update({ status: "failed", ai_error: message.slice(0, 500) }).eq("id", runId);
}

/**
 * Advances the AI step by one small unit of work, so each request stays short
 * and the page can show progress: one batch of products, or the final summary.
 * Products whose details haven't changed reuse earlier AI results for the brand.
 */
export async function runIntelligenceAiStep(supabase: ServerSupabase, ws: Workspace, runId: string): Promise<AiStepResult> {
  if (!isClaudeConfigured()) throw new ServiceError("AI analysis is switched off: ANTHROPIC_API_KEY is not set on the server.");

  const { data: run, error } = await supabase
    .from("product_intelligence_runs")
    .select("id, brand_id, status, summary, brands ( name, category, website_url )")
    .eq("organization_id", ws.organization.id)
    .eq("id", runId)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the analysis");
  if (!run || !run.brands) throw new ServiceError("Analysis not found.");
  if (run.status === "completed") return { done: true, processed: 0, remaining: 0, stage: "done" };
  if (run.status !== "ai_running") {
    await supabase.from("product_intelligence_runs").update({ status: "ai_running", ai_error: null }).eq("id", runId);
  }
  const brand = run.brands;

  const { data: pending, error: pendingError } = await supabase
    .from("product_intelligence_items")
    .select("id, sku, content_hash, attributes, missing, issues, readiness")
    .eq("organization_id", ws.organization.id)
    .eq("run_id", runId)
    .is("ai", null)
    .order("line")
    .limit(100);
  if (pendingError) throw toServiceError(pendingError, "load products for AI");

  if (pending.length) {
    let processed = 0;

    // 1. Reuse earlier results for unchanged products (no API cost).
    const { data: reusable, error: reuseError } = await supabase
      .from("product_intelligence_items")
      .select("content_hash, ai, ai_model")
      .eq("organization_id", ws.organization.id)
      .eq("brand_id", run.brand_id)
      .in("content_hash", [...new Set(pending.map((p) => p.content_hash))])
      .not("ai", "is", null)
      .limit(500);
    if (reuseError) throw toServiceError(reuseError, "look up earlier AI results");
    const byHash = new Map(reusable.map((r) => [r.content_hash, r]));

    const toAsk: typeof pending = [];
    await Promise.all(
      pending.map(async (p) => {
        const hit = byHash.get(p.content_hash);
        if (!hit) return void toAsk.push(p);
        const { error: e } = await supabase.from("product_intelligence_items").update({ ai: hit.ai, ai_model: hit.ai_model }).eq("id", p.id);
        if (e) throw toServiceError(e, "save AI results");
        processed += 1;
      }),
    );

    // 2. Ask Claude about one batch of the rest.
    const batch = toAsk.slice(0, INTELLIGENCE_AI_BATCH_SIZE);
    if (batch.length) {
      try {
        const { model, insights } = await withAiUsage({ supabase, ws, brandId: run.brand_id, agent: "product-intelligence" }, () => categoriseBatch(
          { name: brand.name, category: brand.category },
          batch.map((p) => {
            const details = p.attributes as unknown as ProductDetails;
            return {
              sku: p.sku,
              missing: p.missing.map(attributeLabel),
              issues: (p.issues as unknown as Issue[]).map((i) => i.message),
              product: aiInputFor(details),
            };
          }),
        ));
        const bySku = new Map(insights.map((i) => [i.sku, i]));
        await Promise.all(
          batch.map(async (p) => {
            // A SKU Claude skipped gets a neutral entry so the run can finish.
            const insight: SkuInsight = bySku.get(p.sku) ?? {
              sku: p.sku,
              marketplace_category: "",
              product_type: "",
              inferred_attributes: [],
              relevant_missing: [],
              opportunity: "",
              priority: "low",
            };
            const { error: e } = await supabase
              .from("product_intelligence_items")
              .update({ ai: insight as unknown as Json, ai_model: model })
              .eq("id", p.id);
            if (e) throw toServiceError(e, "save AI results");
          }),
        );
        processed += batch.length;
      } catch (err) {
        if (err instanceof ServiceError) throw err;
        console.error("[product-intelligence ai]", err);
        const message = describeClaudeError(err);
        await failRun(supabase, runId, message);
        throw new ServiceError(message);
      }
    }

    const { count, error: countError } = await supabase
      .from("product_intelligence_items")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", ws.organization.id)
      .eq("run_id", runId)
      .is("ai", null);
    if (countError) throw toServiceError(countError, "count remaining products");
    return { done: false, processed, remaining: count ?? 0, stage: "products" };
  }

  // 3. Every product has its note: write the catalogue-level opportunities.
  const { data: items, error: itemsError } = await supabase
    .from("product_intelligence_items")
    .select("sku, readiness, ai")
    .eq("organization_id", ws.organization.id)
    .eq("run_id", runId)
    .order("readiness")
    .limit(1000);
  if (itemsError) throw toServiceError(itemsError, "load AI results");

  const notes = items.map((i) => ({ ...i, ai: i.ai as unknown as SkuInsight }));
  const categoryCounts = new Map<string, number>();
  for (const n of notes) {
    const top = n.ai.marketplace_category?.split(">").slice(0, 2).map((s) => s.trim()).join(" > ");
    if (top) categoryCounts.set(top, (categoryCounts.get(top) ?? 0) + 1);
  }
  const rank = { high: 0, medium: 1, low: 2 } as const;
  const skuNotes = notes
    .filter((n) => n.ai.opportunity)
    .sort((a, b) => rank[a.ai.priority] - rank[b.ai.priority] || a.readiness - b.readiness)
    .slice(0, 150)
    .map((n) => ({ sku: n.sku, type: n.ai.product_type, priority: n.ai.priority, readiness: n.readiness, note: n.ai.opportunity }));

  try {
    const { model, insights } = await withAiUsage({ supabase, ws, brandId: run.brand_id, agent: "product-intelligence" }, () => summariseCatalogue({
      brand: { name: brand.name, category: brand.category, website: brand.website_url },
      summary: run.summary as unknown as CatalogueSummary,
      marketplaceCategories: [...categoryCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 25),
      skuNotes,
    }));
    const { error: saveError } = await supabase
      .from("product_intelligence_runs")
      .update({ status: "completed", insights: insights as unknown as Json, ai_model: model, ai_error: null, completed_at: new Date().toISOString() })
      .eq("id", runId);
    if (saveError) throw toServiceError(saveError, "save the AI summary");
  } catch (err) {
    if (err instanceof ServiceError) throw err;
    console.error("[product-intelligence summary]", err);
    const message = describeClaudeError(err);
    await failRun(supabase, runId, message);
    throw new ServiceError(message);
  }
  return { done: true, processed: 0, remaining: 0, stage: "done" };
}
