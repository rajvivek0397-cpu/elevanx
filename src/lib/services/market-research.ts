import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import { createHash } from "node:crypto";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import {
  analyseMarket,
  defaultMarketplaces,
  RESEARCH_MARKETPLACES,
  researchMarketplaceLabel,
  splitCompetitorNames,
  type AdSearchTerm,
  type MarketAnalysis,
  type OwnProduct,
  type PricingCompetitorPrice,
  type ResearchBrief,
  type ResearchMarketplace,
  type StoredKeyword,
  type StoredListing,
} from "@/lib/domain/market-research";
import type { ImportResearchInput, ResearchBriefInput } from "@/lib/validation/market-research";
import { describeClaudeError, isClaudeConfigured } from "@/lib/ai/claude";
import { PROMPT_VERSION, marketResearchReportSchema, researchOnWeb, writeMarketResearchReport, type WebSource } from "@/lib/ai/market-research";
import { isSchemaError, ServiceError, toServiceError } from "./errors";

const PAGE = 1000;
const MAX_ROWS = 50_000;
const num = (v: number | string | null) => (v === null ? null : Number(v));

type Brand = { id: string; name: string; category: string; website_url: string | null };

async function getBrand(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<Brand | null> {
  const { data, error } = await supabase.from("brands").select("id, name, category, website_url").eq("organization_id", ws.organization.id).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  return data;
}

async function readPaged<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>, context: string, optional = false) {
  const out: T[] = [];
  for (let at = 0; at < MAX_ROWS; at += PAGE) {
    const { data, error } = await read(at, at + PAGE - 1);
    if (error) {
      // Another agent's table that isn't set up yet just means no data from it.
      if (optional && isSchemaError(error)) return [];
      throw toServiceError(error, context);
    }
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

const isMarketplace = (m: string): m is ResearchMarketplace => (RESEARCH_MARKETPLACES as readonly string[]).includes(m);

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export async function listResearchBrands(supabase: ServerSupabase, ws: Workspace) {
  const org = ws.organization.id;
  const [brands, briefs, uploads, reports] = await Promise.all([
    supabase.from("brands").select("id, name, category").eq("organization_id", org).order("name").limit(500),
    supabase.from("market_research_profiles").select("brand_id, target_marketplaces").eq("organization_id", org).limit(1000),
    supabase.from("market_research_uploads").select("brand_id, kind").eq("organization_id", org).limit(5000),
    supabase.from("market_research_reports").select("brand_id, updated_at, web_research").eq("organization_id", org).limit(1000),
  ]);
  if (brands.error) throw toServiceError(brands.error, "load brands");
  if (briefs.error) throw toServiceError(briefs.error, "load research briefs");
  if (uploads.error) throw toServiceError(uploads.error, "load research files");
  if (reports.error) throw toServiceError(reports.error, "load research reports");
  const briefBy = new Map(briefs.data.map((b) => [b.brand_id, b.target_marketplaces]));
  const reportBy = new Map(reports.data.map((r) => [r.brand_id, r]));
  return brands.data.map((b) => ({
    ...b,
    marketplaces: briefBy.get(b.id) ?? null,
    competitorFiles: uploads.data.filter((u) => u.brand_id === b.id && u.kind === "competitors").length,
    keywordFiles: uploads.data.filter((u) => u.brand_id === b.id && u.kind === "keywords").length,
    reportAt: reportBy.get(b.id)?.updated_at ?? null,
    webResearch: reportBy.get(b.id)?.web_research ?? false,
  }));
}

// ---------------------------------------------------------------------------
// Reading a brand's research
// ---------------------------------------------------------------------------

async function loadBrief(supabase: ServerSupabase, ws: Workspace, brand: Brand): Promise<{ brief: ResearchBrief; saved: boolean }> {
  const { data, error } = await supabase
    .from("market_research_profiles")
    .select("focus, target_marketplaces, price_min, price_max, known_competitors, notes, web_research")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brand.id)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the research brief");
  if (!data) {
    return {
      saved: false,
      brief: { focus: null, target_marketplaces: defaultMarketplaces(brand.category), price_min: null, price_max: null, known_competitors: null, notes: null, web_research: true },
    };
  }
  return {
    saved: true,
    brief: { ...data, target_marketplaces: data.target_marketplaces.filter(isMarketplace), price_min: num(data.price_min), price_max: num(data.price_max) },
  };
}

async function loadBrandResearch(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const brand = await getBrand(supabase, ws, brandId);
  if (!brand) return null;
  const org = ws.organization.id;
  const [{ brief, saved }, uploadsRes] = await Promise.all([
    loadBrief(supabase, ws, brand),
    supabase.from("market_research_uploads").select("id, kind, marketplace, file_name, row_count, created_at").eq("organization_id", org).eq("brand_id", brandId).order("created_at", { ascending: false }).limit(100),
  ]);
  if (uploadsRes.error) throw toServiceError(uploadsRes.error, "load the research files");
  const uploads = uploadsRes.data;

  const [listings, keywords, products, pricing, adTerms] = await Promise.all([
    uploads.some((u) => u.kind === "competitors")
      ? readPaged(
          (from, to) =>
            supabase
              .from("market_competitor_listings")
              .select("marketplace, competitor, title, product_id, price, mrp, rating, reviews, sales_rank, monthly_units, monthly_revenue, url")
              .eq("organization_id", org)
              .eq("brand_id", brandId)
              .order("id")
              .range(from, to),
          "load the competitor listings",
        )
      : Promise.resolve([]),
    uploads.some((u) => u.kind === "keywords")
      ? readPaged(
          (from, to) =>
            supabase
              .from("market_keywords")
              .select("marketplace, keyword, search_volume, search_rank, impressions, clicks, purchases, competing_products")
              .eq("organization_id", org)
              .eq("brand_id", brandId)
              .order("id")
              .range(from, to),
          "load the search terms",
        )
      : Promise.resolve([]),
    readPaged(
      (from, to) => supabase.from("products").select("sku, name, category, selling_price, mrp").eq("organization_id", org).eq("brand_id", brandId).order("id").range(from, to),
      "load the product catalogue",
      true,
    ),
    readPaged(
      (from, to) => supabase.from("competitor_prices").select("marketplace, competitor, product, price").eq("organization_id", org).eq("brand_id", brandId).order("id").range(from, to),
      "load competitor prices",
      true,
    ),
    readPaged(
      (from, to) =>
        supabase
          .from("ads_lines")
          .select("marketplace, search_term, impressions, clicks, orders")
          .eq("organization_id", org)
          .eq("brand_id", brandId)
          .eq("report_type", "search_term")
          .not("search_term", "is", null)
          .order("id")
          .range(from, to),
      "load ad search terms",
      true,
    ),
  ]);

  const analysis = analyseMarket({
    brandName: brand.name,
    brief,
    listings: listings.map((l): StoredListing => ({ ...l, price: num(l.price), mrp: num(l.mrp), rating: num(l.rating), monthly_revenue: num(l.monthly_revenue) })),
    keywords: keywords as StoredKeyword[],
    ownProducts: products.map((p): OwnProduct => ({ ...p, selling_price: Number(p.selling_price), mrp: Number(p.mrp) })),
    // The pricing agent's "website" and "other" stay as they are; Amazon and Flipkart match.
    pricingPrices: pricing.map((p): PricingCompetitorPrice => ({ marketplace: p.marketplace === "website" ? "own_website" : p.marketplace, competitor: p.competitor, product: p.product, price: Number(p.price) })),
    adTerms: adTerms.map((t): AdSearchTerm => ({ marketplace: t.marketplace, search_term: t.search_term ?? "", impressions: Number(t.impressions), clicks: t.clicks, orders: t.orders })),
  });
  const payload = reportPayload(brand, brief, analysis);
  return { brand, brief, briefSaved: saved, uploads, analysis, payload, inputsHash: hashPayload(payload) };
}

function reportPayload(brand: Brand, brief: ResearchBrief, a: MarketAnalysis) {
  return {
    brand: { name: brand.name, category: brand.category, website: brand.website_url },
    brief: {
      product_focus: brief.focus,
      target_marketplaces: brief.target_marketplaces.map(researchMarketplaceLabel),
      target_price_range_rupees: brief.price_min !== null || brief.price_max !== null ? { from: brief.price_min, to: brief.price_max } : null,
      competitors_named_by_team: splitCompetitorNames(brief.known_competitors),
      notes: brief.notes,
    },
    currency: "INR",
    data_from: a.coverage,
    landscape_by_marketplace: a.landscape.map((l) => ({ ...l, marketplace: researchMarketplaceLabel(l.marketplace) })),
    brand_own_prices: a.ownPrices,
    brand_price_position: a.pricePosition.map((p) => ({ ...p, marketplace: researchMarketplaceLabel(p.marketplace) })),
    competitors: a.competitors.slice(0, 20).map((c) => ({ ...c, marketplaces: c.marketplaces.map(researchMarketplaceLabel) })),
    competitors_total: a.competitors.length,
    keyword_totals: a.keywordTotals,
    top_search_terms: a.keywords.slice(0, 40).map((k) => ({ ...k, marketplace: researchMarketplaceLabel(k.marketplace) })),
    signals: a.signals,
    data_notes: a.notes,
  };
}

const hashPayload = (payload: unknown) => createHash("sha256").update(JSON.stringify({ v: PROMPT_VERSION, p: payload })).digest("hex");

const sourceList = (v: Json): WebSource[] =>
  Array.isArray(v)
    ? v.flatMap((s) => (s && typeof s === "object" && !Array.isArray(s) && typeof s.url === "string" && typeof s.id === "number" ? [{ id: s.id, url: s.url, title: typeof s.title === "string" ? s.title : s.url }] : []))
    : [];

/** A brand's brief, files, analysis and latest report. */
export async function getBrandResearch(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const loaded = await loadBrandResearch(supabase, ws, brandId);
  if (!loaded) return null;
  const { data, error } = await supabase
    .from("market_research_reports")
    .select("report, sources, web_research, inputs_hash, ai_model, updated_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the research report");
  const parsed = data ? marketResearchReportSchema.safeParse(data.report) : null;
  return {
    brand: loaded.brand,
    brief: loaded.brief,
    briefSaved: loaded.briefSaved,
    uploads: loaded.uploads,
    analysis: loaded.analysis,
    report:
      data && parsed?.success
        ? { content: parsed.data, sources: sourceList(data.sources), webResearch: data.web_research, model: data.ai_model, updatedAt: data.updated_at, stale: data.inputs_hash !== loaded.inputsHash }
        : null,
  };
}

// ---------------------------------------------------------------------------
// Brief and files
// ---------------------------------------------------------------------------

export async function saveResearchBrief(supabase: ServerSupabase, ws: Workspace, input: ResearchBriefInput) {
  if (!(await getBrand(supabase, ws, input.brand_id))) throw new ServiceError("Brand not found.");
  const { brand_id, ...values } = input;
  const target_marketplaces = [...new Set(values.target_marketplaces)];
  const { data: existing, error } = await supabase.from("market_research_profiles").select("brand_id").eq("organization_id", ws.organization.id).eq("brand_id", brand_id).maybeSingle();
  if (error) throw toServiceError(error, "load the research brief");
  const { error: saveError } = existing
    ? await supabase
        .from("market_research_profiles")
        .update({ ...values, target_marketplaces, updated_by: ws.user.id, updated_at: new Date().toISOString() })
        .eq("organization_id", ws.organization.id)
        .eq("brand_id", brand_id)
    : await supabase.from("market_research_profiles").insert({ ...values, target_marketplaces, brand_id, organization_id: ws.organization.id, updated_by: ws.user.id });
  if (saveError) throw toServiceError(saveError, "save the research brief");
}

export async function importResearchFile(supabase: ServerSupabase, ws: Workspace, input: ImportResearchInput) {
  if (!(await getBrand(supabase, ws, input.brand_id))) throw new ServiceError("Brand not found.");
  const org = ws.organization.id;
  const { data: upload, error } = await supabase
    .from("market_research_uploads")
    .insert({ organization_id: org, brand_id: input.brand_id, kind: input.kind, marketplace: input.marketplace, file_name: input.file_name, row_count: input.lines.length, created_by: ws.user.id })
    .select("id")
    .single();
  if (error) throw toServiceError(error, "save the file");
  const common = { organization_id: org, brand_id: input.brand_id, upload_id: upload.id, marketplace: input.marketplace };
  try {
    for (let i = 0; i < input.lines.length; i += 500) {
      const { error: lineError } =
        input.kind === "competitors"
          ? await supabase.from("market_competitor_listings").insert(
              input.lines.slice(i, i + 500).map(([competitor, title, product_id, price, mrp, rating, reviews, sales_rank, monthly_units, monthly_revenue, url]) => ({
                ...common,
                competitor: competitor || null,
                title: title || null,
                product_id: product_id || null,
                price,
                mrp,
                rating,
                reviews,
                sales_rank,
                monthly_units,
                monthly_revenue,
                url,
              })),
            )
          : await supabase.from("market_keywords").insert(
              input.lines.slice(i, i + 500).map(([keyword, search_volume, search_rank, impressions, clicks, purchases, competing_products]) => ({
                ...common,
                keyword,
                search_volume,
                search_rank,
                impressions,
                clicks,
                purchases,
                competing_products,
              })),
            );
      if (lineError) throw toServiceError(lineError, "save the file's lines");
    }
  } catch (err) {
    await supabase.from("market_research_uploads").delete().eq("organization_id", org).eq("id", upload.id);
    throw err;
  }
  return { lines: input.lines.length };
}

export async function deleteResearchUpload(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase.from("market_research_uploads").delete().eq("organization_id", ws.organization.id).eq("id", id).select("brand_id").maybeSingle();
  if (error) throw toServiceError(error, "remove the file");
  if (!data) throw new ServiceError("File not found.");
  return data.brand_id;
}

// ---------------------------------------------------------------------------
// Research report (Claude)
// ---------------------------------------------------------------------------

export async function generateMarketResearch(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<{ reused: boolean; sources: number }> {
  const loaded = await loadBrandResearch(supabase, ws, brandId);
  if (!loaded) throw new ServiceError("Brand not found.");
  const { brief, payload, inputsHash } = loaded;
  if (!loaded.briefSaved) throw new ServiceError("Save the research brief first (target marketplaces and product focus).");

  const { data: existing, error } = await supabase.from("market_research_reports").select("id, inputs_hash").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the research report");
  // Without web research the same inputs give the same report. With it, rewriting fetches fresh pages.
  if (existing?.inputs_hash === inputsHash && !brief.web_research) return { reused: true, sources: 0 };

  if (!isClaudeConfigured()) throw new ServiceError("AI reports are switched off: ANTHROPIC_API_KEY is not set on the server.");
  let web: Awaited<ReturnType<typeof researchOnWeb>> | null = null;
  let result: Awaited<ReturnType<typeof writeMarketResearchReport>>;
  try {
    if (brief.web_research) web = await withAiUsage({ supabase, ws, brandId: brandId, agent: "market-research" }, () => researchOnWeb({ brand: payload.brand, brief: payload.brief, competitors_in_data: payload.competitors.slice(0, 10).map((c) => c.name) }));
    result = await withAiUsage({ supabase, ws, brandId: brandId, agent: "market-research" }, () => writeMarketResearchReport(payload, web));
  } catch (err) {
    console.error("[market research ai]", err);
    throw new ServiceError(describeClaudeError(err));
  }
  const report = result.report as unknown as Json;
  const sources = (web?.sources ?? []) as unknown as Json;
  const values = { report, sources, web_research: Boolean(web), inputs_hash: inputsHash, ai_model: result.model };
  const { error: saveError } = existing
    ? await supabase
        .from("market_research_reports")
        .update({ ...values, created_by: ws.user.id, updated_at: new Date().toISOString() })
        .eq("id", existing.id)
    : await supabase.from("market_research_reports").insert({ ...values, organization_id: ws.organization.id, brand_id: brandId, created_by: ws.user.id });
  if (saveError) throw toServiceError(saveError, "save the research report");
  return { reused: false, sources: web?.sources.length ?? 0 };
}
