// The client-facing layout of the Website Audit report, worked out by plain
// code from the rule checks and findings (no AI, nothing invented).
//
// The audit engine scores six technical categories (SEO, product listing,
// user experience, conversion, trust, technical). The ElevanX report plan
// asks for six business sections instead: website health, product content,
// image health, SEO readiness, marketplace readiness and pricing &
// competitive readiness. This module regroups the same checks into those
// sections, scores them with the same formula, and builds the coverage
// note, priority lists, a 90-day roadmap and the matching ElevanX services.
// Sections with no usable evidence are shown as "Not assessed", never
// guessed.

import type { Severity } from "@/lib/validation/audit-report";
import type { CheckResult, WebsiteAuditReport, WebsiteCategoryKey } from "@/lib/validation/website-audit";
import { SEVERITY_WEIGHT } from "./website-audit-scoring";

export const REPORT_SECTION_KEYS = ["website_health", "product_content", "image_health", "seo", "marketplace_readiness", "pricing_readiness"] as const;
export type ReportSectionKey = (typeof REPORT_SECTION_KEYS)[number];

export const REPORT_SECTION_LABELS: Record<ReportSectionKey, string> = {
  website_health: "Website health",
  product_content: "Product content health",
  image_health: "Image health",
  seo: "SEO readiness",
  marketplace_readiness: "Marketplace readiness",
  pricing_readiness: "Pricing and competitive readiness",
};

export const REPORT_SECTION_DESCRIPTIONS: Record<ReportSectionKey, string> = {
  website_health: "Mobile setup, broken links, search, add to cart, stock, contact options, policies, HTTPS and speed.",
  product_content: "Product descriptions, structured product data and whether your catalogue appears on the site.",
  image_health: "Number of product photos, photo resolution and image alt text.",
  seo: "Page titles, meta descriptions, headings, sitemap and indexing.",
  marketplace_readiness: "Amazon and Flipkart listings, stock and sales leakage, from the reports you uploaded.",
  pricing_readiness: "Visible prices and selling price vs MRP on your website.",
};

/** Which report section each rule check belongs to. Every check is in exactly one. */
export const CHECK_SECTION: Record<string, ReportSectionKey> = {
  seo_title: "seo",
  seo_meta_description: "seo",
  seo_h1: "seo",
  seo_sitemap: "seo",
  seo_noindex: "seo",
  seo_image_alt: "image_health",
  product_image_count: "image_health",
  product_image_resolution: "image_health",
  product_description: "product_content",
  product_schema: "product_content",
  product_catalogue_match: "product_content",
  product_price: "pricing_readiness",
  product_price_above_mrp: "pricing_readiness",
};

/** Section of a check, falling back on its category for checks not listed above. */
export function sectionOfCheck(id: string | null, category: WebsiteCategoryKey): ReportSectionKey {
  if (id && CHECK_SECTION[id]) return CHECK_SECTION[id];
  if (category === "seo") return "seo";
  if (category === "product_listing") return "product_content";
  return "website_health";
}

type FindingLike = {
  check_id: string | null;
  category: WebsiteCategoryKey;
  severity: Severity;
  title: string;
  recommendation: string | null;
  source: "rule" | "ai" | "ai_image";
  review_status?: "pending" | "approved" | "rejected";
};

export function sectionOfFinding(f: FindingLike): ReportSectionKey {
  if (f.source === "ai_image") return "image_health";
  return sectionOfCheck(f.check_id, f.category);
}

const RESULT_VALUE = { pass: 1, warning: 0.5, fail: 0 } as const;

/** Same formula as the category scores: severity-weighted, unavailable checks left out. */
export function scoreChecks(checks: CheckResult[]): number | null {
  let earned = 0;
  let possible = 0;
  for (const c of checks) {
    if (c.status === "unavailable") continue;
    const w = SEVERITY_WEIGHT[c.severity];
    possible += w;
    earned += w * RESULT_VALUE[c.status];
  }
  return possible ? Math.round((100 * earned) / possible) : null;
}

export type ReportSection = {
  key: ReportSectionKey;
  score: number | null;
  assessed: boolean;
  /** Why the section has no score, or what it is based on. */
  note: string;
  checks: { ran: number; total: number };
  issues: { high: number; medium: number; low: number };
};

export type Priority = "high" | "medium" | "low";
export const priorityOf = (s: Severity): Priority => (s === "critical" || s === "high" ? "high" : s);
export const PRIORITY_LABELS: Record<Priority, string> = { high: "High priority", medium: "Medium priority", low: "Low priority" };

export type RoadmapPhase = { key: "now" | "next" | "later"; label: string; window: string; items: { title: string; action: string; section: ReportSectionKey }[]; more: number };

export type ServiceRecommendation = { service: string; agents: string; why: string };

export type ReportSections = {
  coverage: { checksRan: number; checksTotal: number; percent: number; sectionsAssessed: number; pagesRead: number; productsFound: number; imagesMeasured: number; notAssessed: string[] };
  sections: ReportSection[];
  priorities: Record<Priority, FindingLike[]>;
  roadmap: RoadmapPhase[];
  services: ServiceRecommendation[];
};

const ROADMAP_LIMIT = 6;

/** Shown findings only: staff-rejected findings never reach the report. */
const visible = <T extends FindingLike>(findings: T[]) => findings.filter((f) => f.review_status !== "rejected");

export function buildReportSections<T extends FindingLike>(report: WebsiteAuditReport, allFindings: T[]): Omit<ReportSections, "priorities"> & { priorities: Record<Priority, T[]> } {
  const findings = visible(allFindings);
  const bySection = new Map<ReportSectionKey, T[]>(REPORT_SECTION_KEYS.map((k) => [k, []]));
  for (const f of findings) bySection.get(sectionOfFinding(f))!.push(f);

  const count = (list: T[]) => ({
    high: list.filter((f) => priorityOf(f.severity) === "high").length,
    medium: list.filter((f) => f.severity === "medium").length,
    low: list.filter((f) => f.severity === "low").length,
  });

  const market = report.marketplace;
  const sections: ReportSection[] = REPORT_SECTION_KEYS.map((key) => {
    const own = report.checks.filter((c) => sectionOfCheck(c.id, c.category) === key);
    const ran = own.filter((c) => c.status !== "unavailable").length;
    const issues = count(bySection.get(key)!);
    if (key === "marketplace_readiness") {
      if (!market) {
        return { key, score: null, assessed: false, note: "Not assessed: no Amazon or Flipkart reports were uploaded for this audit. Upload listing and sales reports to measure marketplace readiness and sales leakage.", checks: { ran: 0, total: 0 }, issues };
      }
      const listings = market.marketplaces.reduce((s, m) => s + m.listings, 0);
      const active = market.marketplaces.reduce((s, m) => s + m.active, 0);
      return {
        key,
        score: listings ? Math.round((100 * active) / listings) : null,
        assessed: listings > 0,
        note: listings
          ? `${active} of ${listings} uploaded marketplace listings are active. The score is the share of active listings; sales leakage in rupees is shown separately.`
          : "Reports were uploaded but they contained no listings.",
        checks: { ran: 0, total: 0 },
        issues,
      };
    }
    const score = scoreChecks(own);
    let note = score === null ? "Not assessed: none of this section's checks could run on the pages that were read." : `Based on ${ran} of ${own.length} checks that could run.`;
    if (key === "pricing_readiness") {
      note += " Competitor prices are not part of the website audit and are never estimated; use Pricing Intelligence with a competitor price sheet for that comparison.";
    }
    return { key, score, assessed: score !== null, note, checks: { ran, total: own.length }, issues };
  });

  const checksRan = report.checks.filter((c) => c.status !== "unavailable").length;
  const checksTotal = report.checks.length;
  const coverage = {
    checksRan,
    checksTotal,
    percent: checksTotal ? Math.round((100 * checksRan) / checksTotal) : 0,
    sectionsAssessed: sections.filter((s) => s.assessed).length,
    pagesRead: report.crawl.pages.filter((p) => p.status !== null && p.status < 400).length,
    productsFound: report.crawl.products_found,
    imagesMeasured: report.crawl.images_inspected,
    notAssessed: sections.filter((s) => !s.assessed).map((s) => REPORT_SECTION_LABELS[s.key]),
  };

  const priorities: Record<Priority, T[]> = { high: [], medium: [], low: [] };
  for (const f of findings) priorities[priorityOf(f.severity)].push(f);

  const phase = (key: RoadmapPhase["key"], label: string, window: string, list: T[]): RoadmapPhase => ({
    key,
    label,
    window,
    items: list.slice(0, ROADMAP_LIMIT).map((f) => ({ title: f.title, action: f.recommendation ?? "See the finding for details.", section: sectionOfFinding(f) })),
    more: Math.max(0, list.length - ROADMAP_LIMIT),
  });
  const roadmap = [
    phase("now", "Fix first", "Next 2 weeks", priorities.high),
    phase("next", "Then improve", "Within 30 days", priorities.medium),
    phase("later", "Polish", "Within 90 days", priorities.low),
  ];

  return { coverage, sections, priorities, roadmap, services: recommendServices(sections, !!market) };
}

/**
 * ElevanX services that match the sections with problems. Service names
 * come from the ElevanX service list (docs/ElevenX_Business_PRD.md); no
 * prices are shown in the report.
 */
export function recommendServices(sections: ReportSection[], hasMarketplaceData: boolean): ServiceRecommendation[] {
  const issues = (k: ReportSectionKey) => {
    const s = sections.find((x) => x.key === k);
    return s ? s.issues.high + s.issues.medium + s.issues.low : 0;
  };
  const weak = (k: ReportSectionKey) => {
    const s = sections.find((x) => x.key === k);
    return !!s && (issues(k) > 0 || (s.score !== null && s.score < 70));
  };
  const out: ServiceRecommendation[] = [];
  if (weak("product_content") || weak("image_health")) {
    out.push({
      service: "Listing optimisation (100–250 SKUs)",
      agents: "Product Intelligence, Listing & Content, Creative Intelligence",
      why: `${issues("product_content") + issues("image_health")} product content and image issue(s) found. We complete missing product details with you, rewrite titles and descriptions per marketplace, and plan better photos.`,
    });
  }
  if (weak("pricing_readiness")) {
    out.push({
      service: "Pricing review",
      agents: "Pricing & Market Intelligence",
      why: "Price problems were found on the website. We check margins after fees and compare with competitor prices you share.",
    });
  }
  const market = sections.find((s) => s.key === "marketplace_readiness");
  if (!hasMarketplaceData) {
    out.push({
      service: "Marketplace launch package",
      agents: "Launch readiness audit, Product Intelligence, Listing & Content, Creative, Pricing",
      why: "Marketplace readiness was not assessed. If you are not yet on Amazon or Flipkart, we prepare the catalogue, listings and prices for launch; if you are, share your reports for a full check.",
    });
  } else if (market && (issues("marketplace_readiness") > 0 || (market.score !== null && market.score < 90))) {
    out.push({
      service: "Monthly marketplace management",
      agents: "Inventory, Ads, Marketplace Performance, client report",
      why: "Your marketplace reports show inactive or out-of-stock listings or sales leakage. We monitor and fix these every month.",
    });
  }
  if (weak("website_health") || weak("seo")) {
    out.push({
      service: "Re-audit after fixes",
      agents: "Website Audit",
      why: `${issues("website_health") + issues("seo")} website and SEO issue(s) found. Once your web team fixes them, a re-audit confirms the score went up.`,
    });
  }
  return out;
}
