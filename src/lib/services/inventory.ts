import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import { createHash } from "node:crypto";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import { normalizeSku } from "@/lib/domain/format";
import {
  analyseInventory,
  buildAlerts,
  dayNumber,
  isoFromDay,
  normaliseInventorySettings,
  type InventoryAnalysis,
  type InventorySettings,
  type SalesLine,
  type StockLine,
} from "@/lib/domain/inventory";
import { SALES_HISTORY_DAYS } from "@/lib/domain/inventory-sheet";
import type { ImportSalesInput, ImportStockInput, InventorySettingsInput } from "@/lib/validation/inventory";
import { describeClaudeError, isClaudeConfigured } from "@/lib/ai/claude";
import { PROMPT_VERSION, inventoryReportSchema, writeInventoryReport, type InventoryReport } from "@/lib/ai/inventory";
import { ServiceError, toServiceError } from "./errors";

/** Most SKUs sent to Claude for one report (the most urgent first; the rest are in the summary). */
const REPORT_SKU_LIMIT = 150;
/** PostgREST returns at most 1,000 rows per request, so bigger reads are paged. */
const PAGE = 1000;
const MAX_SALES_ROWS = 200_000;

async function getBrand(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase.from("brands").select("id, name, category").eq("organization_id", ws.organization.id).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  return data;
}

async function requireBrand(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const brand = await getBrand(supabase, ws, brandId);
  if (!brand) throw new ServiceError("Brand not found.");
  return brand;
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

/** Every brand, with when stock and sales were last uploaded and whether a report exists. */
export async function listInventoryBrands(supabase: ServerSupabase, ws: Workspace) {
  const [brands, uploads, reports] = await Promise.all([
    supabase.from("brands").select("id, name, category").eq("organization_id", ws.organization.id).order("name").limit(500),
    supabase.from("inventory_uploads").select("brand_id, kind, created_at").eq("organization_id", ws.organization.id).order("created_at", { ascending: false }).limit(1000),
    supabase.from("inventory_reports").select("brand_id, updated_at").eq("organization_id", ws.organization.id).limit(1000),
  ]);
  if (brands.error) throw toServiceError(brands.error, "load brands");
  if (uploads.error) throw toServiceError(uploads.error, "load inventory uploads");
  if (reports.error) throw toServiceError(reports.error, "load inventory reports");
  const last = new Map<string, { stock: string | null; sales: string | null; files: number }>();
  for (const u of uploads.data) {
    const entry = last.get(u.brand_id) ?? { stock: null, sales: null, files: 0 };
    entry.files += 1;
    entry[u.kind] ??= u.created_at;
    last.set(u.brand_id, entry);
  }
  const reportAt = new Map(reports.data.map((r) => [r.brand_id, r.updated_at]));
  return brands.data.map((b) => ({ ...b, stockAt: last.get(b.id)?.stock ?? null, salesAt: last.get(b.id)?.sales ?? null, files: last.get(b.id)?.files ?? 0, reportAt: reportAt.get(b.id) ?? null }));
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

async function readSettings(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase.from("inventory_settings").select("settings").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the reorder settings");
  return { settings: normaliseInventorySettings(data?.settings), saved: Boolean(data) };
}

export async function saveInventorySettings(supabase: ServerSupabase, ws: Workspace, input: InventorySettingsInput) {
  await requireBrand(supabase, ws, input.brand_id);
  const { brand_id, ...rest } = input;
  const settings = normaliseInventorySettings(rest);
  const values = { settings: settings as unknown as Json, updated_by: ws.user.id, updated_at: new Date().toISOString() };
  const { saved } = await readSettings(supabase, ws, brand_id);
  // No upsert: the brand column has no UPDATE grant, and ON CONFLICT DO UPDATE would need one.
  const { error } = saved
    ? await supabase.from("inventory_settings").update(values).eq("organization_id", ws.organization.id).eq("brand_id", brand_id)
    : await supabase.from("inventory_settings").insert({ brand_id, organization_id: ws.organization.id, ...values });
  if (error) throw toServiceError(error, "save the reorder settings");
}

// ---------------------------------------------------------------------------
// Reading a brand's inventory
// ---------------------------------------------------------------------------

async function loadSales(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<SalesLine[]> {
  const { data: newest, error } = await supabase
    .from("inventory_sales")
    .select("sold_on")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .order("sold_on", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw toServiceError(error, "load sales history");
  if (!newest) return [];
  const from = isoFromDay(dayNumber(newest.sold_on) - (SALES_HISTORY_DAYS - 1));
  const out: SalesLine[] = [];
  for (let at = 0; at < MAX_SALES_ROWS; at += PAGE) {
    const { data, error: pageError } = await supabase
      .from("inventory_sales")
      .select("sku, channel, sold_on, units")
      .eq("organization_id", ws.organization.id)
      .eq("brand_id", brandId)
      .gte("sold_on", from)
      .order("sold_on")
      .order("id")
      .range(at, at + PAGE - 1);
    if (pageError) throw toServiceError(pageError, "load sales history");
    out.push(...data);
    if (data.length < PAGE) break;
  }
  return out;
}

async function loadStock(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<StockLine[]> {
  const out: StockLine[] = [];
  for (let at = 0; at < 20 * PAGE; at += PAGE) {
    const { data, error } = await supabase
      .from("inventory_stock")
      .select(
        "source, location, sku, name, available, inbound, reserved, unsellable, age_0_90, age_91_180, age_181_365, age_365_plus, received_on, book_qty, counted_qty, unit_cost, lead_time_days, moq, inventory_uploads ( as_of, created_at )",
      )
      .eq("organization_id", ws.organization.id)
      .eq("brand_id", brandId)
      .order("id")
      .range(at, at + PAGE - 1);
    if (error) throw toServiceError(error, "load stock");
    for (const { inventory_uploads: up, unit_cost, ...line } of data) {
      out.push({ ...line, unit_cost: unit_cost === null ? null : Number(unit_cost), as_of: up?.as_of ?? up?.created_at.slice(0, 10) ?? null });
    }
    if (data.length < PAGE) break;
  }
  return out;
}

async function loadBrandInventory(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const brand = await getBrand(supabase, ws, brandId);
  if (!brand) return null;
  const [{ settings, saved }, stock, sales, costs, products] = await Promise.all([
    readSettings(supabase, ws, brandId),
    loadStock(supabase, ws, brandId),
    loadSales(supabase, ws, brandId),
    supabase.from("pricing_costs").select("sku, unit_cost, packaging_cost").eq("organization_id", ws.organization.id).eq("brand_id", brandId).limit(PAGE),
    supabase.from("products").select("sku, name").eq("organization_id", ws.organization.id).eq("brand_id", brandId).limit(PAGE),
  ]);
  // Pricing costs and the catalogue are extras: inventory still works without them.
  const pricingCosts = new Map((costs.data ?? []).map((c) => [c.sku, Number(c.unit_cost) + Number(c.packaging_cost)]));
  const catalogueNames = new Map((products.data ?? []).map((p) => [normalizeSku(p.sku), p.name]));
  const analysis = analyseInventory({ stock, sales, settings, pricingCosts, catalogueSkus: new Set(catalogueNames.keys()), catalogueNames });
  const alerts = buildAlerts(analysis, settings);
  const payload = reportPayload(brand, analysis, alerts, settings);
  return { brand, settings, settingsSaved: saved, analysis, alerts, payload, inputsHash: hashPayload(payload) };
}

function reportPayload(brand: { name: string; category: string }, a: InventoryAnalysis, alerts: ReturnType<typeof buildAlerts>, settings: InventorySettings) {
  return {
    brand,
    settings: {
      supplier_lead_time_days: settings.leadTimeDays,
      safety_stock_days: settings.safetyDays,
      supplier_order_covers_days: settings.orderCoverDays,
      overstock_after_days: settings.overstockDays,
      keep_at_fba_or_flipkart_days: settings.marketplaceCoverDays,
      days_to_send_stock_to_fba_or_flipkart: settings.transferDays,
      forecast_rule: "60% of the last 28 days' daily average + 40% of the last 90 days' (shorter history: its plain average)",
    },
    stock_report_dates: a.stockDates,
    summary: a.summary,
    alerts: alerts.slice(0, 60),
    reconciliation: {
      count_differences: a.reconciliation.countDifferences.slice(0, 30),
      selling_without_stock: a.reconciliation.sellingWithoutStock.slice(0, 30),
      not_in_catalogue: a.reconciliation.notInCatalogue.slice(0, 30),
      unsellable: a.reconciliation.unsellable.slice(0, 30),
    },
    skus_included: Math.min(a.skus.length, REPORT_SKU_LIMIT),
    skus: a.skus.slice(0, REPORT_SKU_LIMIT).map((s) => ({
      sku: s.sku,
      name: s.name?.slice(0, 100) ?? null,
      status: s.status,
      available: s.available,
      inbound: s.inbound,
      by_place: Object.fromEntries(Object.entries(s.places).map(([k, p]) => [k, { available: p.available, inbound: p.inbound, unsellable: p.unsellable }])),
      forecast_daily: s.forecast.daily,
      forecast_next_30_days: s.forecast.next30,
      trend_vs_previous_4_weeks_pct: s.forecast.trendPct,
      days_of_cover: s.coverDays,
      stock_out_date: s.stockOutDate,
      order_within_days: s.orderInDays,
      reorder_units: s.reorderUnits,
      lead_time_days: s.leadTimeDays,
      units_older_than_180_days: s.agedUnits,
      stock_value: s.stockValue,
      marketplace_plans: s.marketplacePlans.map((p) => ({ place: p.place, available: p.available, days_of_cover: p.coverDays, status: p.status, send_units: p.sendUnits, still_short_units: p.shortUnits })),
      flags: s.flags,
    })),
  };
}

const hashPayload = (payload: unknown) => createHash("sha256").update(JSON.stringify({ v: PROMPT_VERSION, p: payload })).digest("hex");

/** A brand's full inventory picture, its files and the latest report. */
export async function getBrandInventory(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const loaded = await loadBrandInventory(supabase, ws, brandId);
  if (!loaded) return null;
  const [uploads, report] = await Promise.all([
    supabase
      .from("inventory_uploads")
      .select("id, kind, source, file_name, row_count, sku_count, as_of, period_start, period_end, created_at")
      .eq("organization_id", ws.organization.id)
      .eq("brand_id", brandId)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("inventory_reports").select("report, inputs_hash, ai_model, updated_at").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle(),
  ]);
  if (uploads.error) throw toServiceError(uploads.error, "load inventory files");
  if (report.error) throw toServiceError(report.error, "load the inventory report");
  const parsed = report.data ? inventoryReportSchema.safeParse(report.data.report) : null;
  return {
    brand: loaded.brand,
    settings: loaded.settings,
    settingsSaved: loaded.settingsSaved,
    analysis: loaded.analysis,
    alerts: loaded.alerts,
    uploads: uploads.data,
    report:
      report.data && parsed?.success
        ? { content: parsed.data, model: report.data.ai_model, updatedAt: report.data.updated_at, stale: report.data.inputs_hash !== loaded.inputsHash }
        : null,
  };
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

async function insertInChunks<T>(rows: T[], size: number, insert: (chunk: T[]) => PromiseLike<{ error: import("@supabase/supabase-js").PostgrestError | null }>, context: string) {
  for (let i = 0; i < rows.length; i += size) {
    const { error } = await insert(rows.slice(i, i + size));
    if (error) throw toServiceError(error, context);
  }
}

export type StockImportResult = { lines: number; skus: number; replaced: number };

/** Saves a stock report. It replaces the earlier stock report from the same place. */
export async function importStock(supabase: ServerSupabase, ws: Workspace, input: ImportStockInput): Promise<StockImportResult> {
  await requireBrand(supabase, ws, input.brand_id);
  const org = ws.organization.id;
  const skus = new Set(input.lines.map((l) => normalizeSku(l.sku)));
  const { data: upload, error } = await supabase
    .from("inventory_uploads")
    .insert({
      organization_id: org,
      brand_id: input.brand_id,
      kind: "stock",
      source: input.source,
      file_name: input.file_name,
      row_count: input.lines.length,
      sku_count: skus.size,
      as_of: input.as_of ?? new Date().toISOString().slice(0, 10),
      created_by: ws.user.id,
    })
    .select("id")
    .single();
  if (error) throw toServiceError(error, "save the stock report");
  try {
    await insertInChunks(
      input.lines,
      500,
      (chunk) =>
        supabase.from("inventory_stock").insert(
          chunk.map((l) => ({ ...l, sku: normalizeSku(l.sku), organization_id: org, brand_id: input.brand_id, upload_id: upload.id, source: input.source })),
        ),
      "save the stock lines",
    );
  } catch (err) {
    await supabase.from("inventory_uploads").delete().eq("organization_id", org).eq("id", upload.id);
    throw err;
  }
  // Only now remove the older report from the same place, so a failed upload never loses stock.
  const { data: old, error: delError } = await supabase
    .from("inventory_uploads")
    .delete()
    .eq("organization_id", org)
    .eq("brand_id", input.brand_id)
    .eq("kind", "stock")
    .eq("source", input.source)
    .neq("id", upload.id)
    .select("id");
  if (delError) throw toServiceError(delError, "replace the older stock report");
  return { lines: input.lines.length, skus: skus.size, replaced: old.length };
}

export type SalesImportResult = { lines: number; skus: number; units: number; replacedFiles: number; from: string; to: string };

/** Saves sales history. Days already uploaded for the same SKUs and channels are replaced, so a re-upload never double counts. */
export async function importSales(supabase: ServerSupabase, ws: Workspace, input: ImportSalesInput): Promise<SalesImportResult> {
  await requireBrand(supabase, ws, input.brand_id);
  const org = ws.organization.id;
  const days = input.lines.map((l) => l[2]).sort();
  const from = days[0];
  const to = days[days.length - 1];
  const skus = new Set(input.lines.map((l) => normalizeSku(l[0])));

  // Remove the overlapping days first (per channel and SKU), then add the new ones.
  const byChannel = new Map<string, Set<string>>();
  for (const [sku, channel] of input.lines) {
    const set = byChannel.get(channel) ?? new Set<string>();
    set.add(normalizeSku(sku));
    byChannel.set(channel, set);
  }
  for (const [channel, set] of byChannel) {
    const list = [...set];
    for (let i = 0; i < list.length; i += 100) {
      const { error } = await supabase
        .from("inventory_sales")
        .delete()
        .eq("organization_id", org)
        .eq("brand_id", input.brand_id)
        .eq("channel", channel as ImportSalesInput["lines"][number][1])
        .in("sku", list.slice(i, i + 100))
        .gte("sold_on", from)
        .lte("sold_on", to);
      if (error) throw toServiceError(error, "replace older sales");
    }
  }

  const { data: upload, error } = await supabase
    .from("inventory_uploads")
    .insert({
      organization_id: org,
      brand_id: input.brand_id,
      kind: "sales",
      source: input.channel,
      file_name: input.file_name,
      row_count: input.lines.length,
      sku_count: skus.size,
      period_start: from,
      period_end: to,
      created_by: ws.user.id,
    })
    .select("id")
    .single();
  if (error) throw toServiceError(error, "save the sales history");
  try {
    await insertInChunks(
      input.lines,
      1000,
      (chunk) =>
        supabase.from("inventory_sales").insert(
          chunk.map(([sku, channel, sold_on, units]) => ({ organization_id: org, brand_id: input.brand_id, upload_id: upload.id, sku: normalizeSku(sku), channel, sold_on, units })),
        ),
      "save the sales lines",
    );
  } catch (err) {
    await supabase.from("inventory_uploads").delete().eq("organization_id", org).eq("id", upload.id);
    throw err;
  }

  // Older sales files whose every line was just replaced are removed from the list.
  const { data: others, error: listError } = await supabase
    .from("inventory_uploads")
    .select("id")
    .eq("organization_id", org)
    .eq("brand_id", input.brand_id)
    .eq("kind", "sales")
    .neq("id", upload.id)
    .limit(200);
  if (listError) throw toServiceError(listError, "tidy older sales files");
  let replacedFiles = 0;
  for (const o of others) {
    const { count, error: countError } = await supabase.from("inventory_sales").select("id", { count: "exact", head: true }).eq("organization_id", org).eq("upload_id", o.id);
    if (countError) throw toServiceError(countError, "tidy older sales files");
    if (count === 0) {
      await supabase.from("inventory_uploads").delete().eq("organization_id", org).eq("id", o.id);
      replacedFiles += 1;
    }
  }
  return { lines: input.lines.length, skus: skus.size, units: input.lines.reduce((a, l) => a + l[3], 0), replacedFiles, from, to };
}

export async function deleteUpload(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase.from("inventory_uploads").delete().eq("organization_id", ws.organization.id).eq("id", id).select("brand_id").maybeSingle();
  if (error) throw toServiceError(error, "remove the file");
  if (!data) throw new ServiceError("File not found.");
  return data.brand_id;
}

// ---------------------------------------------------------------------------
// Inventory report (Claude)
// ---------------------------------------------------------------------------

export async function generateInventoryReport(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<{ reused: boolean }> {
  const loaded = await loadBrandInventory(supabase, ws, brandId);
  if (!loaded) throw new ServiceError("Brand not found.");
  const { analysis, payload, inputsHash } = loaded;
  if (!analysis.skus.length) throw new ServiceError("Upload a stock report or sales history first: the report needs numbers to interpret.");

  const { data: existing, error } = await supabase.from("inventory_reports").select("id, inputs_hash").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the inventory report");
  if (existing?.inputs_hash === inputsHash) return { reused: true };

  if (!isClaudeConfigured()) throw new ServiceError("AI reports are switched off: ANTHROPIC_API_KEY is not set on the server.");
  let result: Awaited<ReturnType<typeof writeInventoryReport>>;
  try {
    result = await withAiUsage({ supabase, ws, brandId: brandId, agent: "inventory" }, () => writeInventoryReport(payload));
  } catch (err) {
    console.error("[inventory ai]", err);
    throw new ServiceError(describeClaudeError(err));
  }
  const report = result.report as InventoryReport as unknown as Json;
  const { error: saveError } = existing
    ? await supabase
        .from("inventory_reports")
        .update({ report, inputs_hash: inputsHash, ai_model: result.model, created_by: ws.user.id, updated_at: new Date().toISOString() })
        .eq("id", existing.id)
    : await supabase.from("inventory_reports").insert({ organization_id: ws.organization.id, brand_id: brandId, report, inputs_hash: inputsHash, ai_model: result.model, created_by: ws.user.id });
  if (saveError) throw toServiceError(saveError, "save the inventory report");
  return { reused: false };
}
