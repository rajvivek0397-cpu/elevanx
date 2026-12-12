import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { CatalogueSummary } from "@/lib/domain/product-intelligence";
import { catalogueInsightsSchema } from "@/lib/ai/product-intelligence";
import { auditReportSchema } from "@/lib/validation/audit-report";
import { websiteAuditReportSchema } from "@/lib/validation/website-audit";
import { launchReportSchema } from "@/lib/validation/launch-readiness";
import { lossMakers, performanceSection, type ClientReportData, type ReportSection } from "@/lib/domain/client-report";
import { getBrandAds } from "./ads";
import { getBrandPerformance } from "./marketplace-performance";
import { getBrandResearch } from "./market-research";
import { getBrandInventory } from "./inventory";
import { loadMarketplaceLeakage } from "./marketplace-reports";
import { getPricingRun } from "./pricing";
import { toServiceError } from "./errors";

/**
 * Everything the client report shows for one brand: the latest saved result of
 * each agent. A section with no data is null; a section that fails to load
 * (for example a database update not run yet) is null and listed in
 * `unavailable`, so one broken agent never breaks the whole report.
 */
export async function getClientReport(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<ClientReportData | null> {
  const org = ws.organization.id;
  const { data: brand, error } = await supabase.from("brands").select("id, name, category, country, website_url").eq("organization_id", org).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  if (!brand) return null;

  const unavailable: ReportSection[] = [];
  const safe = async <T>(sections: ReportSection[], load: () => Promise<T | null>): Promise<T | null> => {
    try {
      return await load();
    } catch (err) {
      console.error(`[client report] ${sections.join(", ")}`, err);
      unavailable.push(...sections);
      return null;
    }
  };

  const [audits, leakage, catalogue, inventory, ads, performance, research] = await Promise.all([
    safe(["audit", "launch"], () => loadAudits(supabase, ws, brandId)),
    safe(["leakage"], () => loadMarketplaceLeakage(supabase, ws, brandId)),
    safe(["catalogue"], () => loadCatalogue(supabase, ws, brandId)),
    safe(["inventory"], () => loadInventory(supabase, ws, brandId)),
    safe(["ads"], () => loadAds(supabase, ws, brandId)),
    safe(["performance"], () => loadPerformance(supabase, ws, brandId)),
    safe(["research"], () => loadResearch(supabase, ws, brandId)),
  ]);
  // Pricing is worked out on the latest product analysis.
  const pricing = catalogue ? await safe(["pricing"], () => loadPricing(supabase, ws, catalogue.runId)) : null;

  return {
    brand,
    preparedBy: ws.organization.name,
    generatedAt: new Date().toISOString(),
    audit: audits?.audit ?? null,
    launch: audits?.launch ?? null,
    performance,
    // Live numbers from the uploaded reports, else the ones saved in the latest audit.
    leakage: leakage && leakage.marketplaces.length ? leakage : (audits?.audit?.report.marketplace ?? null),
    catalogue,
    pricing,
    inventory,
    ads,
    research,
    unavailable,
  };
}

async function loadAudits(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase
    .from("audit_jobs")
    .select("id, audit_type, overall_score, report, completed_at, created_at, review_status")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .eq("status", "completed")
    .order("completed_at", { ascending: false, nullsFirst: false })
    .limit(20);
  if (error) throw toServiceError(error, "load audits");
  let audit: ClientReportData["audit"] = null;
  let launch: ClientReportData["launch"] = null;
  for (const job of data) {
    const completedAt = job.completed_at ?? job.created_at;
    if (job.audit_type === "launch") {
      if (launch) continue;
      const parsed = launchReportSchema.safeParse(job.report);
      if (parsed.success) launch = { id: job.id, completedAt, score: job.overall_score, report: parsed.data };
    } else {
      if (audit) continue;
      const v2 = websiteAuditReportSchema.safeParse(job.report);
      if (v2.success) {
        if (job.review_status === "rejected") continue;
        const { data: rows, error: fError } = await supabase
          .from("audit_findings")
          .select("title, recommendation, severity")
          .eq("organization_id", ws.organization.id)
          .eq("audit_id", job.id)
          .neq("review_status", "rejected")
          .in("severity", ["critical", "high"])
          .order("position")
          .limit(6);
        if (fError) throw toServiceError(fError, "load the audit findings");
        audit = { version: 2, id: job.id, completedAt, score: job.overall_score, report: v2.data, problems: rows.map((r) => ({ title: r.title, recommendation: r.recommendation })) };
        continue;
      }
      const parsed = auditReportSchema.safeParse(job.report);
      if (parsed.success) audit = { version: 1, id: job.id, completedAt, score: job.overall_score, report: parsed.data };
    }
  }
  return { audit, launch };
}

async function loadCatalogue(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<ClientReportData["catalogue"]> {
  const { data: run, error } = await supabase
    .from("product_intelligence_runs")
    .select("id, file_name, summary, insights, created_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the product analysis");
  if (!run) return null;
  const summary = run.summary as unknown as CatalogueSummary;
  if (typeof summary?.skuCount !== "number") return null;
  const insights = run.insights ? catalogueInsightsSchema.safeParse(run.insights) : null;

  // Listing content is optional: a missing table just means no listings yet.
  const { data: content } = await supabase.from("listing_content").select("status").eq("organization_id", ws.organization.id).eq("run_id", run.id).limit(5000);
  const rows = content ?? [];
  return {
    runId: run.id,
    fileName: run.file_name,
    createdAt: run.created_at,
    summary,
    insights: insights?.success ? insights.data : null,
    listings: { written: rows.length, approved: rows.filter((r) => r.status === "approved").length },
  };
}

async function loadPricing(supabase: ServerSupabase, ws: Workspace, runId: string): Promise<ClientReportData["pricing"]> {
  const run = await getPricingRun(supabase, ws, runId);
  if (!run) return null;
  // Margins need costs; positions need competitor prices. Without either there is nothing to say.
  if (!run.summary.withCost && !run.summary.withCompetitors && !run.report) return null;
  return {
    runId,
    createdAt: run.run.created_at,
    targetMarginPct: run.settings.targetMarginPct,
    summary: run.summary,
    lossMakers: lossMakers(run.rows.map((r) => r.pricing)),
    report: run.report ? { content: run.report.content, updatedAt: run.report.updatedAt, stale: run.report.stale } : null,
  };
}

async function loadInventory(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<ClientReportData["inventory"]> {
  const inv = await getBrandInventory(supabase, ws, brandId);
  if (!inv || !inv.uploads.length) return null;
  const dates = Object.values(inv.analysis.stockDates).filter((d): d is string => Boolean(d)).sort();
  return {
    summary: inv.analysis.summary,
    alerts: inv.alerts,
    stockAsOf: dates.at(-1) ?? null,
    report: inv.report ? { content: inv.report.content, updatedAt: inv.report.updatedAt, stale: inv.report.stale } : null,
  };
}

async function loadAds(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<ClientReportData["ads"]> {
  const ads = await getBrandAds(supabase, ws, brandId);
  if (!ads || !ads.uploads.length) return null;
  const { analysis } = ads;
  const starts = analysis.marketplaces.map((m) => m.periodStart).filter((d): d is string => Boolean(d)).sort();
  const ends = analysis.marketplaces.map((m) => m.periodEnd).filter((d): d is string => Boolean(d)).sort();
  return {
    targetAcosPct: analysis.settings.targetAcosPct,
    totals: analysis.totals,
    period: starts.length && ends.length ? { from: starts[0], to: ends[ends.length - 1] } : null,
    negatives: analysis.terms.negate.length,
    toScale: analysis.terms.scale.length,
    report: ads.report ? { content: ads.report.content, updatedAt: ads.report.updatedAt, stale: ads.report.stale } : null,
  };
}

async function loadPerformance(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<ClientReportData["performance"]> {
  const perf = await getBrandPerformance(supabase, ws, brandId);
  if (!perf) return null;
  return performanceSection(perf.analysis, perf.report ? { content: perf.report.content, updatedAt: perf.report.updatedAt, stale: perf.report.stale } : null);
}

async function loadResearch(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<ClientReportData["research"]> {
  const r = await getBrandResearch(supabase, ws, brandId);
  if (!r?.report) return null;
  return {
    report: r.report.content,
    sources: r.report.sources,
    webResearch: r.report.webResearch,
    updatedAt: r.report.updatedAt,
    stale: r.report.stale,
    competitorsInData: r.analysis.competitors.length,
    searchTerms: r.analysis.keywordTotals.terms,
  };
}

/** Areas with data per brand, for the list of client reports. Cheap: brand ids only. */
export async function listReportCoverage(supabase: ServerSupabase, ws: Workspace) {
  const org = ws.organization.id;
  const { data: brands, error } = await supabase.from("brands").select("id, name, category, updated_at").eq("organization_id", org).order("name").limit(500);
  if (error) throw toServiceError(error, "load brands");
  // A table that doesn't exist yet (database update not run) just counts as no data.
  const ids = async (query: PromiseLike<{ data: { brand_id: string }[] | null }>) => new Set(((await query).data ?? []).map((r) => r.brand_id));
  const [audits, leakage, catalogue, inventory, ads, research] = await Promise.all([
    ids(supabase.from("audit_jobs").select("brand_id").eq("organization_id", org).eq("status", "completed").limit(5000)),
    ids(supabase.from("marketplace_report_uploads").select("brand_id").eq("organization_id", org).limit(5000)),
    ids(supabase.from("product_intelligence_runs").select("brand_id").eq("organization_id", org).limit(5000)),
    ids(supabase.from("inventory_uploads").select("brand_id").eq("organization_id", org).limit(5000)),
    ids(supabase.from("ads_uploads").select("brand_id").eq("organization_id", org).limit(5000)),
    ids(supabase.from("market_research_reports").select("brand_id").eq("organization_id", org).limit(5000)),
  ]);
  return brands.map((b) => ({
    ...b,
    areas: [
      audits.has(b.id) && "Audit",
      leakage.has(b.id) && "Sales leakage",
      catalogue.has(b.id) && "Catalogue & pricing",
      inventory.has(b.id) && "Inventory",
      ads.has(b.id) && "Ads",
      research.has(b.id) && "Market research",
    ].filter((a): a is string => Boolean(a)),
  }));
}
