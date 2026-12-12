import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import { createHash } from "node:crypto";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import { normalizeSku } from "@/lib/domain/format";
import {
  MARKETPLACES,
  normaliseSettings,
  priceSku,
  summarisePricing,
  type CompetitorPrice,
  type PricingSettings,
  type SkuCosts,
  type SkuPricing,
} from "@/lib/domain/pricing";
import type { AddCompetitorInput, ImportPricingSheetInput, SaveCostsInput } from "@/lib/validation/pricing";
import { describeClaudeError, isClaudeConfigured } from "@/lib/ai/claude";
import { PROMPT_VERSION, positioningReportSchema, writePositioningReport, type PositioningReport } from "@/lib/ai/pricing";
import { ServiceError, toServiceError } from "./errors";

/** Most SKUs sent to Claude for one report (the rest are counted in the summary). */
const REPORT_SKU_LIMIT = 300;

// ---------------------------------------------------------------------------
// Fee settings
// ---------------------------------------------------------------------------

export async function getPricingSettings(supabase: ServerSupabase, ws: Workspace) {
  const { data, error } = await supabase
    .from("pricing_settings")
    .select("settings, updated_at")
    .eq("organization_id", ws.organization.id)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the fee tables");
  return { settings: normaliseSettings(data?.settings), saved: Boolean(data), updatedAt: data?.updated_at ?? null };
}

export async function savePricingSettings(supabase: ServerSupabase, ws: Workspace, settings: PricingSettings) {
  const clean = normaliseSettings(settings);
  // No upsert: the organization column has no UPDATE grant, and ON CONFLICT DO UPDATE would need one.
  const { data: existing, error: readError } = await supabase.from("pricing_settings").select("organization_id").eq("organization_id", ws.organization.id).maybeSingle();
  if (readError) throw toServiceError(readError, "save the fee tables");
  const values = { settings: clean as unknown as Json, updated_by: ws.user.id, updated_at: new Date().toISOString() };
  const { error } = existing
    ? await supabase.from("pricing_settings").update(values).eq("organization_id", ws.organization.id)
    : await supabase.from("pricing_settings").insert({ organization_id: ws.organization.id, ...values });
  if (error) throw toServiceError(error, "save the fee tables");
}

/** Goes back to the built-in (assumed) rates. */
export async function resetPricingSettings(supabase: ServerSupabase, ws: Workspace) {
  const { error } = await supabase.from("pricing_settings").delete().eq("organization_id", ws.organization.id);
  if (error) throw toServiceError(error, "reset the fee tables");
}

// ---------------------------------------------------------------------------
// Reading an analysed SKU sheet with its pricing
// ---------------------------------------------------------------------------

async function getRun(supabase: ServerSupabase, ws: Workspace, runId: string) {
  const { data, error } = await supabase
    .from("product_intelligence_runs")
    .select("id, brand_id, file_name, sku_count, created_at, brands ( id, name, category )")
    .eq("organization_id", ws.organization.id)
    .eq("id", runId)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the analysis");
  return data;
}

/** Product analyses with how many SKUs have costs and whether a report exists. */
export async function listPricingRuns(supabase: ServerSupabase, ws: Workspace) {
  const [runs, reports] = await Promise.all([
    supabase
      .from("product_intelligence_runs")
      .select("id, brand_id, file_name, sku_count, created_at, brands ( name )")
      .eq("organization_id", ws.organization.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("pricing_reports").select("run_id, updated_at").eq("organization_id", ws.organization.id).limit(1000),
  ]);
  if (runs.error) throw toServiceError(runs.error, "load product analyses");
  if (reports.error) throw toServiceError(reports.error, "load pricing reports");
  const reportAt = new Map(reports.data.map((r) => [r.run_id, r.updated_at]));
  return runs.data.map((r) => ({ ...r, reportAt: reportAt.get(r.id) ?? null }));
}

type ItemRow = { id: string; line: number; sku: string; name: string; attributes: Json };

type Attrs = { category?: string; mrp?: number; selling_price?: number; gst_rate?: number; weight?: string; dimensions?: string };

const productOf = (item: ItemRow) => {
  const a = (item.attributes ?? {}) as Attrs;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return {
    sku: item.sku,
    name: item.name,
    category: typeof a.category === "string" ? a.category : undefined,
    mrp: n(a.mrp),
    sellingPrice: n(a.selling_price),
    gstRate: n(a.gst_rate),
    weight: typeof a.weight === "string" ? a.weight : undefined,
    dimensions: typeof a.dimensions === "string" ? a.dimensions : undefined,
  };
};

async function loadBrandPricingData(supabase: ServerSupabase, ws: Workspace, brandId: string, skus: string[] | null) {
  let costsQ = supabase
    .from("pricing_costs")
    .select("sku, unit_cost, packaging_cost, other_cost, updated_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId);
  let compQ = supabase
    .from("competitor_prices")
    .select("id, sku, marketplace, competitor, product, price, url, observed_on, source, created_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .order("price");
  if (skus) {
    costsQ = costsQ.in("sku", skus);
    compQ = compQ.in("sku", skus);
  }
  const [costs, competitors] = await Promise.all([costsQ.limit(5000), compQ.limit(10000)]);
  if (costs.error) throw toServiceError(costs.error, "load SKU costs");
  if (competitors.error) throw toServiceError(competitors.error, "load competitor prices");
  const costBySku = new Map<string, SkuCosts & { updatedAt: string }>(
    costs.data.map((c) => [
      c.sku,
      { unitCost: Number(c.unit_cost), packagingCost: Number(c.packaging_cost), otherCost: Number(c.other_cost), updatedAt: c.updated_at },
    ]),
  );
  const compBySku = new Map<string, typeof competitors.data>();
  for (const c of competitors.data) {
    const list = compBySku.get(c.sku) ?? [];
    list.push({ ...c, price: Number(c.price) });
    compBySku.set(c.sku, list);
  }
  return { costBySku, compBySku };
}

function priceItems(items: ItemRow[], data: Awaited<ReturnType<typeof loadBrandPricingData>>, settings: PricingSettings) {
  return items.map((item) => {
    const key = normalizeSku(item.sku);
    const cost = data.costBySku.get(key);
    const competitors: CompetitorPrice[] = (data.compBySku.get(key) ?? []).map((c) => ({ marketplace: c.marketplace, competitor: c.competitor, price: c.price }));
    return {
      itemId: item.id,
      line: item.line,
      pricing: priceSku(productOf(item), cost ? { unitCost: cost.unitCost, packagingCost: cost.packagingCost, otherCost: cost.otherCost } : null, competitors, settings),
    };
  });
}

function reportPayload(brand: { name: string; category: string }, rows: SkuPricing[], settings: PricingSettings) {
  const summary = summarisePricing(rows, settings);
  const ch = (r: SkuPricing, m: (typeof MARKETPLACES)[number]) => {
    const c = r.channels[m];
    return {
      margin_pct: c.current?.marginPct ?? null,
      profit_per_unit: c.current?.profit ?? null,
      marketplace_fees: c.current?.fees ?? null,
      competitors: c.competitors,
      position: c.position,
      gap_vs_median_pct: c.gapPct,
      recommended_price: c.recommendation.price,
      recommendation: c.recommendation.status,
      action: c.recommendation.action,
      break_even_price: c.recommendation.breakEven,
      notes: c.notes,
    };
  };
  return {
    brand,
    settings: {
      target_margin_pct: settings.targetMarginPct,
      shipping_zone_assumed: settings.zone,
      fee_rates_checked: { amazon: settings.amazon.checked, flipkart: settings.flipkart.checked },
      gst_on_fees_claimed_back: settings.feeGstClaimable,
      margin_definition: "profit after GST, marketplace fees and costs, as % of the selling price",
    },
    summary,
    skus_included: Math.min(rows.length, REPORT_SKU_LIMIT),
    skus: rows.slice(0, REPORT_SKU_LIMIT).map((r) => ({
      sku: r.sku,
      name: r.name.slice(0, 120),
      category: r.category,
      mrp: r.mrp,
      selling_price: r.sellingPrice,
      cost_per_unit: r.costs ? r.costs.unitCost + r.costs.packagingCost + r.costs.otherCost : null,
      amazon: ch(r, "amazon"),
      flipkart: ch(r, "flipkart"),
      flags: r.flags,
    })),
  };
}

const hashPayload = (payload: unknown) => createHash("sha256").update(JSON.stringify({ v: PROMPT_VERSION, p: payload })).digest("hex");

async function loadRunPricing(supabase: ServerSupabase, ws: Workspace, runId: string) {
  const run = await getRun(supabase, ws, runId);
  if (!run) return null;
  const [items, { settings, saved }] = await Promise.all([
    supabase
      .from("product_intelligence_items")
      .select("id, line, sku, name, attributes")
      .eq("organization_id", ws.organization.id)
      .eq("run_id", runId)
      .order("line")
      .limit(1000),
    getPricingSettings(supabase, ws),
  ]);
  if (items.error) throw toServiceError(items.error, "load the analysed products");
  const data = await loadBrandPricingData(supabase, ws, run.brand_id, null);
  const rows = priceItems(items.data, data, settings);
  const brand = { name: run.brands?.name ?? "", category: run.brands?.category ?? "" };
  const payload = reportPayload(brand, rows.map((r) => r.pricing), settings);
  return { run, rows, settings, settingsSaved: saved, payload, inputsHash: hashPayload(payload) };
}

/** One analysis with every SKU priced, the catalogue summary and the latest report. */
export async function getPricingRun(supabase: ServerSupabase, ws: Workspace, runId: string) {
  const loaded = await loadRunPricing(supabase, ws, runId);
  if (!loaded) return null;
  const { data: report, error } = await supabase
    .from("pricing_reports")
    .select("report, inputs_hash, ai_model, updated_at")
    .eq("organization_id", ws.organization.id)
    .eq("run_id", runId)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the positioning report");
  const parsedReport = report ? positioningReportSchema.safeParse(report.report) : null;
  return {
    run: loaded.run,
    rows: loaded.rows,
    settings: loaded.settings,
    settingsSaved: loaded.settingsSaved,
    summary: loaded.payload.summary,
    report:
      report && parsedReport?.success
        ? { content: parsedReport.data, model: report.ai_model, updatedAt: report.updated_at, stale: report.inputs_hash !== loaded.inputsHash }
        : null,
  };
}

/** One SKU's pricing, its costs and competitor list, with neighbours for next/previous. */
export async function getPricingItem(supabase: ServerSupabase, ws: Workspace, runId: string, itemId: string) {
  const run = await getRun(supabase, ws, runId);
  if (!run) return null;
  const [item, order, { settings }] = await Promise.all([
    supabase
      .from("product_intelligence_items")
      .select("id, line, sku, name, attributes")
      .eq("organization_id", ws.organization.id)
      .eq("run_id", runId)
      .eq("id", itemId)
      .maybeSingle(),
    supabase.from("product_intelligence_items").select("id").eq("organization_id", ws.organization.id).eq("run_id", runId).order("line").limit(1000),
    getPricingSettings(supabase, ws),
  ]);
  if (item.error) throw toServiceError(item.error, "load the product");
  if (order.error) throw toServiceError(order.error, "load the product list");
  if (!item.data) return null;
  const key = normalizeSku(item.data.sku);
  const data = await loadBrandPricingData(supabase, ws, run.brand_id, [key]);
  const [row] = priceItems([item.data], data, settings);
  const ids = order.data.map((o) => o.id);
  const at = ids.indexOf(itemId);
  return {
    run,
    item: item.data,
    sku: key,
    pricing: row.pricing,
    settings,
    costs: data.costBySku.get(key) ?? null,
    competitors: data.compBySku.get(key) ?? [],
    position: { index: at + 1, total: ids.length, prev: at > 0 ? ids[at - 1] : null, next: at >= 0 && at < ids.length - 1 ? ids[at + 1] : null },
  };
}

// ---------------------------------------------------------------------------
// Costs and competitor prices
// ---------------------------------------------------------------------------

async function assertBrand(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase.from("brands").select("id").eq("organization_id", ws.organization.id).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  if (!data) throw new ServiceError("Brand not found.");
}

export async function saveCosts(supabase: ServerSupabase, ws: Workspace, input: SaveCostsInput) {
  await assertBrand(supabase, ws, input.brand_id);
  await writeCosts(supabase, ws, input.brand_id, [input]);
}

/**
 * Replaces the cost rows of these SKUs (delete, then insert). Not an upsert:
 * the identity columns have no UPDATE grant, which ON CONFLICT DO UPDATE needs.
 */
async function writeCosts(
  supabase: ServerSupabase,
  ws: Workspace,
  brandId: string,
  rows: { sku: string; unit_cost: number; packaging_cost: number; other_cost: number }[],
) {
  const bySku = new Map(rows.map((r) => [normalizeSku(r.sku), r]));
  const skus = [...bySku.keys()];
  const now = new Date().toISOString();
  for (let i = 0; i < skus.length; i += 200) {
    const chunk = skus.slice(i, i + 200);
    const { error: delError } = await supabase.from("pricing_costs").delete().eq("organization_id", ws.organization.id).eq("brand_id", brandId).in("sku", chunk);
    if (delError) throw toServiceError(delError, "save the costs");
    const { error } = await supabase.from("pricing_costs").insert(
      chunk.map((sku) => ({
        organization_id: ws.organization.id,
        brand_id: brandId,
        sku,
        unit_cost: bySku.get(sku)!.unit_cost,
        packaging_cost: bySku.get(sku)!.packaging_cost,
        other_cost: bySku.get(sku)!.other_cost,
        updated_by: ws.user.id,
        updated_at: now,
      })),
    );
    if (error) throw toServiceError(error, "save the costs");
  }
}

export async function addCompetitor(supabase: ServerSupabase, ws: Workspace, input: AddCompetitorInput) {
  await assertBrand(supabase, ws, input.brand_id);
  const { error } = await supabase.from("competitor_prices").insert({
    organization_id: ws.organization.id,
    brand_id: input.brand_id,
    sku: normalizeSku(input.sku),
    marketplace: input.marketplace,
    competitor: input.competitor,
    product: input.product,
    price: input.price,
    url: input.url,
    ...(input.observed_on ? { observed_on: input.observed_on } : {}),
    source: "manual",
    created_by: ws.user.id,
  });
  if (error) throw toServiceError(error, "add the competitor price");
}

export async function deleteCompetitor(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase
    .from("competitor_prices")
    .delete()
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw toServiceError(error, "remove the competitor price");
  if (!data) throw new ServiceError("Competitor price not found.");
}

export type ImportResult = { costs: number; competitors: number; removed: number; unknownSkus: number };

/** Saves the costs and competitor prices from an uploaded sheet for this analysis's brand. */
export async function importPricingSheet(supabase: ServerSupabase, ws: Workspace, input: ImportPricingSheetInput): Promise<ImportResult> {
  const run = await getRun(supabase, ws, input.run_id);
  if (!run) throw new ServiceError("Analysis not found.");
  if (!input.costs.length && !input.competitors.length) throw new ServiceError("The file has no costs or competitor prices to save.");

  const { data: items, error } = await supabase
    .from("product_intelligence_items")
    .select("sku")
    .eq("organization_id", ws.organization.id)
    .eq("run_id", run.id)
    .limit(1000);
  if (error) throw toServiceError(error, "load the analysed products");
  const known = new Set(items.map((i) => normalizeSku(i.sku)));
  const fileSkus = new Set([...input.costs.map((c) => normalizeSku(c.sku)), ...input.competitors.map((c) => normalizeSku(c.sku))]);
  const unknownSkus = [...fileSkus].filter((s) => !known.has(s)).length;

  if (input.costs.length) {
    await writeCosts(supabase, ws, run.brand_id, input.costs);
  }

  let removed = 0;
  if (input.competitors.length) {
    if (input.replace_competitors) {
      const skus = [...new Set(input.competitors.map((c) => normalizeSku(c.sku)))];
      const { data: gone, error: delError } = await supabase
        .from("competitor_prices")
        .delete()
        .eq("organization_id", ws.organization.id)
        .eq("brand_id", run.brand_id)
        .in("sku", skus)
        .select("id");
      if (delError) throw toServiceError(delError, "replace competitor prices");
      removed = gone.length;
    }
    const { error: insError } = await supabase.from("competitor_prices").insert(
      input.competitors.map((c) => ({
        organization_id: ws.organization.id,
        brand_id: run.brand_id,
        sku: normalizeSku(c.sku),
        marketplace: c.marketplace,
        competitor: c.competitor,
        product: c.product,
        price: c.price,
        url: c.url,
        ...(c.observed_on ? { observed_on: c.observed_on } : {}),
        source: "csv" as const,
        created_by: ws.user.id,
      })),
    );
    if (insError) throw toServiceError(insError, "save the competitor prices");
  }
  return { costs: input.costs.length, competitors: input.competitors.length, removed, unknownSkus };
}

// ---------------------------------------------------------------------------
// Positioning report (Claude)
// ---------------------------------------------------------------------------

export async function generatePositioningReport(supabase: ServerSupabase, ws: Workspace, runId: string): Promise<{ reused: boolean }> {
  const loaded = await loadRunPricing(supabase, ws, runId);
  if (!loaded || !loaded.run.brands) throw new ServiceError("Analysis not found.");
  const { run, payload, inputsHash } = loaded;
  if (!payload.summary.withCost && !payload.summary.withCompetitors) {
    throw new ServiceError("Add unit costs or competitor prices first: the report needs numbers to interpret.");
  }

  const { data: existing, error } = await supabase
    .from("pricing_reports")
    .select("id, inputs_hash")
    .eq("organization_id", ws.organization.id)
    .eq("run_id", run.id)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the positioning report");
  if (existing?.inputs_hash === inputsHash) return { reused: true };

  if (!isClaudeConfigured()) throw new ServiceError("AI reports are switched off: ANTHROPIC_API_KEY is not set on the server.");
  let result: Awaited<ReturnType<typeof writePositioningReport>>;
  try {
    result = await withAiUsage({ supabase, ws, brandId: run.brand_id, agent: "pricing" }, () => writePositioningReport(payload));
  } catch (err) {
    console.error("[pricing ai]", err);
    throw new ServiceError(describeClaudeError(err));
  }
  const report = result.report as PositioningReport as unknown as Json;
  if (existing) {
    const { error: upError } = await supabase
      .from("pricing_reports")
      .update({ report, inputs_hash: inputsHash, ai_model: result.model, created_by: ws.user.id, updated_at: new Date().toISOString() })
      .eq("id", existing.id);
    if (upError) throw toServiceError(upError, "save the positioning report");
  } else {
    const { error: insError } = await supabase.from("pricing_reports").insert({
      organization_id: ws.organization.id,
      brand_id: run.brand_id,
      run_id: run.id,
      report,
      inputs_hash: inputsHash,
      ai_model: result.model,
      created_by: ws.user.id,
    });
    if (insError) throw toServiceError(insError, "save the positioning report");
  }
  return { reused: false };
}
