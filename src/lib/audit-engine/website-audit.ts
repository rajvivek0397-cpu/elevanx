import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import { toServiceError } from "@/lib/services/errors";
import { analysePricing, type CatalogueProduct } from "@/lib/domain/audit-pricing";
import { overallWebsiteScore, scoreCategories, SCORING_METHOD } from "@/lib/domain/website-audit-scoring";
import { WEBSITE_CATEGORY_LABELS, type AuditStage, type CategoryScore, type WebsiteAuditReport, type WebsiteFinding } from "@/lib/validation/website-audit";
import type { MarketplaceLeakage } from "@/lib/validation/marketplace-leakage";
import { crawlSite, type CrawlResult } from "./crawl";
import { runChecks } from "./checks";
import { buildFindings } from "./findings";
import { interpretEvidence } from "./interpret";
import { AuditAnalysisError } from "./analyze";
import type { AuditEngineConfig } from "./config";

// The Website Audit pipeline, in order:
// crawl → extract → rule checks → Claude explains → validate findings →
// score in code → save (crawl_pages, audit_findings, audit_scores).
// If the AI step fails the audit still finishes with the rule findings in
// their default wording, and the report says so.

export type StageReporter = (stage: AuditStage, progress: number) => Promise<void>;

type Input = {
  jobId: string;
  brandId: string;
  brand: { name: string; category: string; country: string };
  websiteUrl: string;
  auditType: "basic" | "advanced";
  catalogue: CatalogueProduct[];
  marketplace: MarketplaceLeakage | null;
};

export type WebsiteAuditResult = { report: WebsiteAuditReport; findings: WebsiteFinding[]; categories: CategoryScore[]; crawl: CrawlResult };

function fallbackSummary(brandName: string, categories: CategoryScore[], failed: number, warnings: number, overall: number | null): string {
  const scored = categories.filter((c) => c.score !== null).sort((a, b) => (a.score as number) - (b.score as number));
  const weakest = scored.slice(0, 2).map((c) => `${WEBSITE_CATEGORY_LABELS[c.category].toLowerCase()} (${c.score})`);
  return `${brandName}'s website scored ${overall ?? "–"}/100 on the checks that could run. ${failed} check(s) failed and ${warnings} need attention${weakest.length ? `; the weakest areas are ${weakest.join(" and ")}` : ""}. The AI explanation step did not run, so findings use standard wording.`;
}

export async function runWebsiteAudit(
  supabase: ServerSupabase,
  ws: Workspace,
  config: AuditEngineConfig,
  input: Input,
  report: StageReporter,
): Promise<WebsiteAuditResult> {
  await report("crawling", 5);
  const crawl = await crawlSite(input.websiteUrl, (f) => report("crawling", 5 + Math.round(f * 40)));

  await report("checking", 50);
  const pricing = analysePricing(crawl.websiteProducts, input.catalogue);
  const checks = runChecks({ crawl, auditType: input.auditType, pricing, catalogueCount: input.catalogue.length });

  await report("analysing", 58);
  let ai = null;
  let aiError: string | null = null;
  try {
    ai = await withAiUsage({ supabase, ws, brandId: input.brandId, agent: "brand-audit" }, () =>
      interpretEvidence(config, { brand: input.brand, websiteUrl: crawl.homeUrl, auditType: input.auditType, checks, crawl, marketplace: input.marketplace }),
    );
  } catch (err) {
    aiError = err instanceof AuditAnalysisError ? err.message : "The AI step failed.";
    if (!(err instanceof AuditAnalysisError)) console.error("[website audit ai]", err);
  }

  await report("scoring", 85);
  const { findings, dropped } = buildFindings(checks, ai, crawl.pages, crawl.images.map((i) => i.label));
  const categories = scoreCategories(checks);
  const overall = overallWebsiteScore(categories);
  const failed = checks.filter((c) => c.status === "fail").length;
  const warnings = checks.filter((c) => c.status === "warning").length;
  const unavailable = checks.filter((c) => c.status === "unavailable");

  const limitations = [
    ...(ai?.limitations ?? []),
    ...unavailable.map((c) => `Not checked – ${c.title}: ${c.evidence}`),
    ...(dropped ? [`${dropped} AI observation(s) were left out because their evidence could not be found on the crawled pages.`] : []),
    ...(aiError ? [`AI explanation step: ${aiError} Findings use standard wording.`] : []),
  ];

  const result: WebsiteAuditReport = {
    version: 2,
    audit_type: input.auditType,
    generated_at: new Date().toISOString(),
    model: ai ? config.analysisModel : null,
    ai_status: ai ? "ok" : "failed",
    ai_error: aiError,
    summary: ai?.summary?.trim() || fallbackSummary(input.brand.name, categories, failed, warnings, overall),
    overall_score: overall,
    scoring_method: SCORING_METHOD,
    categories,
    checks,
    top_actions: (ai?.top_actions ?? []).slice(0, 5),
    limitations,
    crawl: {
      home_url: crawl.homeUrl,
      robots_txt: crawl.robotsTxt,
      sitemap_url: crawl.sitemapUrl,
      sitemap_urls: crawl.sitemapUrls.length,
      pages: crawl.pages.map((p) => ({ url: p.url, type: p.type, status: p.status, robots_allowed: p.robotsAllowed, response_ms: p.responseMs })),
      skipped_by_robots: crawl.skippedByRobots.length,
      links_checked: crawl.linkChecks.length,
      products_found: crawl.websiteProducts.length,
      images_inspected: crawl.images.length,
      notes: crawl.notes,
    },
    findings_dropped: dropped,
    ...(input.marketplace ? { marketplace: input.marketplace } : {}),
  };
  return { report: result, findings, categories, crawl };
}

/** Replaces the audit's crawl pages, findings and scores (a retry starts clean). */
export async function saveWebsiteAuditRows(
  supabase: ServerSupabase,
  ws: Workspace,
  ids: { jobId: string; brandId: string },
  result: WebsiteAuditResult,
) {
  const org = ws.organization.id;
  for (const table of ["crawl_pages", "audit_findings", "audit_scores"] as const) {
    const { error } = await supabase.from(table).delete().eq("organization_id", org).eq("audit_id", ids.jobId);
    if (error) throw toServiceError(error, `clear old ${table}`);
  }
  const base = { organization_id: org, brand_id: ids.brandId, audit_id: ids.jobId };

  const pages = result.crawl.pages.map((p) => ({
    ...base,
    url: p.url.slice(0, 2000),
    page_type: p.type,
    http_status: p.status,
    robots_allowed: p.robotsAllowed,
    response_ms: p.responseMs,
    size_bytes: p.bytes,
    error: p.error?.slice(0, 500) ?? null,
    extracted: p.evidence
      ? ({
          title: p.evidence.title,
          meta_description: p.evidence.metaDescription,
          canonical: p.evidence.canonical,
          h1: p.evidence.h1,
          headings: p.evidence.headings.slice(0, 15),
          word_count: p.evidence.wordCount,
          images: p.evidence.images.length,
          images_without_alt: p.evidence.imagesWithoutAlt,
          viewport: p.evidence.viewport,
          noindex: p.evidence.noindex,
          has_add_to_cart: p.evidence.hasAddToCart,
          has_search: p.evidence.hasSearch,
          price_mentions: p.evidence.priceMentions.slice(0, 10),
          products: p.evidence.jsonLdProducts.slice(0, 10).map((j) => ({ name: j.name, sku: j.sku, price: j.price, mrp: j.mrp, available: j.available, images: j.imageCount })),
          contact: p.evidence.contactSignals,
          mixed_content: p.evidence.mixedContent,
        } as unknown as Json)
      : null,
  }));
  if (pages.length) {
    const { error } = await supabase.from("crawl_pages").insert(pages);
    if (error) throw toServiceError(error, "save the crawled pages");
  }

  if (result.findings.length) {
    const { error } = await supabase.from("audit_findings").insert(result.findings.map((f, i) => ({ ...base, ...f, position: i })));
    if (error) throw toServiceError(error, "save the audit findings");
  }

  const { error } = await supabase.from("audit_scores").insert(
    result.categories.map((c) => ({
      ...base,
      category: c.category,
      weight: c.weight,
      score: c.score,
      checks_passed: c.passed,
      checks_warning: c.warnings,
      checks_failed: c.failed,
      checks_unavailable: c.unavailable,
      methodology: SCORING_METHOD,
    })),
  );
  if (error) throw toServiceError(error, "save the audit scores");
}
