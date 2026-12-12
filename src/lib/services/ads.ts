import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import { createHash } from "node:crypto";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import { analyseAds, normaliseAdsSettings, type AdLine, type AdsAnalysis, type AdsUploadInfo, type Metrics } from "@/lib/domain/ads";
import type { AdsSettingsInput, ImportAdsInput } from "@/lib/validation/ads";
import { describeClaudeError, isClaudeConfigured } from "@/lib/ai/claude";
import { PROMPT_VERSION, adsReportSchema, writeAdsReport, type AdsReport } from "@/lib/ai/ads";
import { ServiceError, toServiceError } from "./errors";

/** PostgREST returns at most 1,000 rows per request, so bigger reads are paged. */
const PAGE = 1000;
const MAX_LINES = 60_000;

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

/** Every brand, with when ad reports were last uploaded and whether a report exists. */
export async function listAdsBrands(supabase: ServerSupabase, ws: Workspace) {
  const [brands, uploads, reports] = await Promise.all([
    supabase.from("brands").select("id, name, category").eq("organization_id", ws.organization.id).order("name").limit(500),
    supabase.from("ads_uploads").select("brand_id, marketplace, report_type, spend, created_at").eq("organization_id", ws.organization.id).order("created_at", { ascending: false }).limit(1000),
    supabase.from("ads_reports").select("brand_id, updated_at").eq("organization_id", ws.organization.id).limit(1000),
  ]);
  if (brands.error) throw toServiceError(brands.error, "load brands");
  if (uploads.error) throw toServiceError(uploads.error, "load ad reports");
  if (reports.error) throw toServiceError(reports.error, "load ads recommendations");
  const last = new Map<string, { at: string; files: number; marketplaces: Set<string> }>();
  for (const u of uploads.data) {
    const entry = last.get(u.brand_id) ?? { at: u.created_at, files: 0, marketplaces: new Set<string>() };
    entry.files += 1;
    entry.marketplaces.add(u.marketplace);
    last.set(u.brand_id, entry);
  }
  const reportAt = new Map(reports.data.map((r) => [r.brand_id, r.updated_at]));
  return brands.data.map((b) => ({
    ...b,
    uploadedAt: last.get(b.id)?.at ?? null,
    files: last.get(b.id)?.files ?? 0,
    marketplaces: [...(last.get(b.id)?.marketplaces ?? [])],
    reportAt: reportAt.get(b.id) ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

async function readSettings(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase.from("ads_settings").select("settings").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the ad settings");
  return { settings: normaliseAdsSettings(data?.settings), saved: Boolean(data) };
}

export async function saveAdsSettings(supabase: ServerSupabase, ws: Workspace, input: AdsSettingsInput) {
  await requireBrand(supabase, ws, input.brand_id);
  const { brand_id, ...rest } = input;
  const settings = normaliseAdsSettings(rest);
  const values = { settings: settings as unknown as Json, updated_by: ws.user.id, updated_at: new Date().toISOString() };
  const { saved } = await readSettings(supabase, ws, brand_id);
  // No upsert: the brand column has no UPDATE grant, and ON CONFLICT DO UPDATE would need one.
  const { error } = saved
    ? await supabase.from("ads_settings").update(values).eq("organization_id", ws.organization.id).eq("brand_id", brand_id)
    : await supabase.from("ads_settings").insert({ brand_id, organization_id: ws.organization.id, ...values });
  if (error) throw toServiceError(error, "save the ad settings");
}

// ---------------------------------------------------------------------------
// Reading a brand's ads
// ---------------------------------------------------------------------------

async function loadLines(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<AdLine[]> {
  const out: AdLine[] = [];
  for (let at = 0; at < MAX_LINES; at += PAGE) {
    const { data, error } = await supabase
      .from("ads_lines")
      .select("marketplace, report_type, campaign, ad_group, sku, product_name, search_term, targeting, match_type, impressions, clicks, spend, orders, sales")
      .eq("organization_id", ws.organization.id)
      .eq("brand_id", brandId)
      .order("id")
      .range(at, at + PAGE - 1);
    if (error) throw toServiceError(error, "load ad report lines");
    // numeric columns can arrive as strings.
    for (const l of data) out.push({ ...l, impressions: Number(l.impressions), spend: Number(l.spend), sales: Number(l.sales) });
    if (data.length < PAGE) break;
  }
  return out;
}

async function loadUploads(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase
    .from("ads_uploads")
    .select("id, marketplace, report_type, file_name, row_count, period_start, period_end, spend, sales, created_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) throw toServiceError(error, "load ad report files");
  return data.map((u) => ({ ...u, spend: Number(u.spend), sales: Number(u.sales) }));
}

async function loadBrandAds(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const brand = await getBrand(supabase, ws, brandId);
  if (!brand) return null;
  const [{ settings, saved }, lines, uploads] = await Promise.all([readSettings(supabase, ws, brandId), loadLines(supabase, ws, brandId), loadUploads(supabase, ws, brandId)]);
  const infos: AdsUploadInfo[] = uploads.map((u) => ({ marketplace: u.marketplace, report_type: u.report_type, period_start: u.period_start, period_end: u.period_end }));
  const analysis = analyseAds(lines, infos, settings);
  const payload = reportPayload(brand, analysis);
  return { brand, settingsSaved: saved, analysis, uploads, payload, inputsHash: hashPayload(payload) };
}

const m = (x: Metrics) => ({
  spend: x.spend,
  ad_sales: x.sales,
  orders: x.orders,
  clicks: x.clicks,
  impressions: x.impressions,
  acos_pct: x.acosPct,
  roas: x.roas,
  ctr_pct: x.ctrPct,
  cpc: x.cpc,
  conversion_pct: x.cvrPct,
});

function reportPayload(brand: { name: string; category: string }, a: AdsAnalysis) {
  const term = (t: AdsAnalysis["terms"]["negate"][number]) => ({
    marketplace: t.marketplace,
    search_term: t.term,
    campaign: t.campaign,
    ad_group: t.adGroup,
    keyword_or_target: t.targeting,
    match_type: t.matchType,
    code_suggests: t.action,
    ...m(t.metrics),
  });
  return {
    brand,
    currency: "INR",
    settings: {
      target_acos_pct: a.settings.targetAcosPct,
      negate_after_clicks_with_no_order: a.settings.negateMinClicks,
      negate_after_spend_with_no_order: a.settings.negateMinSpend,
      orders_needed_to_scale: a.settings.scaleMinOrders,
      scale_when_acos_at_most_pct: Math.round(a.settings.targetAcosPct * 0.75 * 10) / 10,
    },
    totals: { ...m(a.totals), total_sales: a.totals.totalSales, tacos_pct: a.totals.tacosPct, wasted_spend: a.totals.wastedSpend, wasted_share_of_spend_pct: a.totals.wastedSharePct },
    by_marketplace: a.marketplaces.map((x) => ({
      marketplace: x.marketplace,
      numbers_from: x.source,
      period: x.periodStart ? `${x.periodStart} to ${x.periodEnd}` : "dates not in file",
      ...m(x.metrics),
      total_sales: x.totalSales,
      tacos_pct: x.tacosPct,
      wasted_spend: x.wastedSpend,
    })),
    campaigns: a.campaigns.slice(0, 40).map((c) => ({ marketplace: c.marketplace, campaign: c.campaign, verdict: c.status, ...m(c.metrics) })),
    campaigns_included: Math.min(a.campaigns.length, 40),
    campaigns_total: a.campaigns.length,
    skus: a.skus.slice(0, 40).map((s) => ({
      marketplace: s.marketplace,
      sku: s.sku,
      name: s.name?.slice(0, 100) ?? null,
      verdict: s.status,
      ...m(s.metrics),
      total_sales: s.totalSales,
      tacos_pct: s.tacosPct,
      ad_share_of_sales_pct: s.adSalesSharePct,
    })),
    skus_total: a.skus.length,
    search_terms: {
      counted: a.terms.counted,
      by_suggestion: a.terms.byAction,
      add_as_negative: a.terms.negate.slice(0, 40).map(term),
      lower_bid: a.terms.reduceBid.slice(0, 25).map(term),
      scale_or_add_exact: a.terms.scale.slice(0, 25).map(term),
    },
    data_notes: a.notes,
  };
}

const hashPayload = (payload: unknown) => createHash("sha256").update(JSON.stringify({ v: PROMPT_VERSION, p: payload })).digest("hex");

/** A brand's ads picture, its files and the latest report. */
export async function getBrandAds(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const loaded = await loadBrandAds(supabase, ws, brandId);
  if (!loaded) return null;
  const { data, error } = await supabase.from("ads_reports").select("report, inputs_hash, ai_model, updated_at").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the ads report");
  const parsed = data ? adsReportSchema.safeParse(data.report) : null;
  return {
    brand: loaded.brand,
    settingsSaved: loaded.settingsSaved,
    analysis: loaded.analysis,
    uploads: loaded.uploads,
    report: data && parsed?.success ? { content: parsed.data, model: data.ai_model, updatedAt: data.updated_at, stale: data.inputs_hash !== loaded.inputsHash } : null,
  };
}

// ---------------------------------------------------------------------------
// Uploads
// ---------------------------------------------------------------------------

export type AdsImportResult = { lines: number; spend: number; sales: number; replaced: number };

/** Saves an ad report. It replaces the earlier report of the same marketplace and type, so spend is never counted twice. */
export async function importAds(supabase: ServerSupabase, ws: Workspace, input: ImportAdsInput): Promise<AdsImportResult> {
  await requireBrand(supabase, ws, input.brand_id);
  const org = ws.organization.id;
  const spend = Math.round(input.lines.reduce((a, l) => a + l[9], 0) * 100) / 100;
  const sales = Math.round(input.lines.reduce((a, l) => a + l[11], 0) * 100) / 100;
  const { data: upload, error } = await supabase
    .from("ads_uploads")
    .insert({
      organization_id: org,
      brand_id: input.brand_id,
      marketplace: input.marketplace,
      report_type: input.report_type,
      file_name: input.file_name,
      row_count: input.lines.length,
      period_start: input.period_start,
      period_end: input.period_end,
      spend,
      sales,
      created_by: ws.user.id,
    })
    .select("id")
    .single();
  if (error) throw toServiceError(error, "save the ad report");
  try {
    for (let i = 0; i < input.lines.length; i += 500) {
      const chunk = input.lines.slice(i, i + 500).map(([campaign, ad_group, sku, product_name, search_term, targeting, match_type, impressions, clicks, lineSpend, orders, lineSales]) => ({
        organization_id: org,
        brand_id: input.brand_id,
        upload_id: upload.id,
        marketplace: input.marketplace,
        report_type: input.report_type,
        campaign: campaign || null,
        ad_group: ad_group || null,
        sku: sku || null,
        product_name: product_name || null,
        search_term: search_term || null,
        targeting: targeting || null,
        match_type: match_type || null,
        impressions,
        clicks,
        spend: lineSpend,
        orders,
        sales: lineSales,
      }));
      const { error: lineError } = await supabase.from("ads_lines").insert(chunk);
      if (lineError) throw toServiceError(lineError, "save the report lines");
    }
  } catch (err) {
    await supabase.from("ads_uploads").delete().eq("organization_id", org).eq("id", upload.id);
    throw err;
  }
  // Only now remove the older report of the same kind, so a failed upload never loses data.
  const { data: old, error: delError } = await supabase
    .from("ads_uploads")
    .delete()
    .eq("organization_id", org)
    .eq("brand_id", input.brand_id)
    .eq("marketplace", input.marketplace)
    .eq("report_type", input.report_type)
    .neq("id", upload.id)
    .select("id");
  if (delError) throw toServiceError(delError, "replace the older report");
  return { lines: input.lines.length, spend, sales, replaced: old.length };
}

export async function deleteAdsUpload(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase.from("ads_uploads").delete().eq("organization_id", ws.organization.id).eq("id", id).select("brand_id").maybeSingle();
  if (error) throw toServiceError(error, "remove the file");
  if (!data) throw new ServiceError("File not found.");
  return data.brand_id;
}

// ---------------------------------------------------------------------------
// Recommendations report (Claude)
// ---------------------------------------------------------------------------

export async function generateAdsReport(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<{ reused: boolean }> {
  const loaded = await loadBrandAds(supabase, ws, brandId);
  if (!loaded) throw new ServiceError("Brand not found.");
  const { analysis, payload, inputsHash } = loaded;
  if (!analysis.totals.spend) throw new ServiceError("Upload an Amazon or Flipkart ad report first: the report needs ad spend to interpret.");

  const { data: existing, error } = await supabase.from("ads_reports").select("id, inputs_hash").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the ads report");
  if (existing?.inputs_hash === inputsHash) return { reused: true };

  if (!isClaudeConfigured()) throw new ServiceError("AI reports are switched off: ANTHROPIC_API_KEY is not set on the server.");
  let result: Awaited<ReturnType<typeof writeAdsReport>>;
  try {
    result = await withAiUsage({ supabase, ws, brandId: brandId, agent: "ads" }, () => writeAdsReport(payload));
  } catch (err) {
    console.error("[ads ai]", err);
    throw new ServiceError(describeClaudeError(err));
  }
  const report = result.report as AdsReport as unknown as Json;
  const { error: saveError } = existing
    ? await supabase.from("ads_reports").update({ report, inputs_hash: inputsHash, ai_model: result.model, created_by: ws.user.id, updated_at: new Date().toISOString() }).eq("id", existing.id)
    : await supabase.from("ads_reports").insert({ organization_id: ws.organization.id, brand_id: brandId, report, inputs_hash: inputsHash, ai_model: result.model, created_by: ws.user.id });
  if (saveError) throw toServiceError(saveError, "save the ads report");
  return { reused: false };
}
