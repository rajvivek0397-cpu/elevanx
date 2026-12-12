import { describe, expect, it } from "vitest";
import { buildReportSections, CHECK_SECTION, priorityOf, scoreChecks } from "@/lib/domain/website-audit-sections";
import type { CheckResult, WebsiteAuditReport } from "@/lib/validation/website-audit";

const check = (id: string, category: CheckResult["category"], status: CheckResult["status"], severity: CheckResult["severity"] = "medium"): CheckResult => ({
  id,
  category,
  title: id,
  problem: id,
  status,
  severity,
  evidence: "e",
  pages: [],
  recommendation: "r",
  impact: "i",
});

const report = (checks: CheckResult[], marketplace?: WebsiteAuditReport["marketplace"]): WebsiteAuditReport => ({
  version: 2,
  audit_type: "basic",
  generated_at: "2026-12-12T00:00:00Z",
  model: null,
  ai_status: "ok",
  ai_error: null,
  summary: "s",
  overall_score: 50,
  scoring_method: "m",
  categories: [],
  checks,
  top_actions: [],
  limitations: [],
  crawl: {
    home_url: "https://acme.in",
    robots_txt: "found",
    sitemap_url: null,
    sitemap_urls: 0,
    pages: [{ url: "https://acme.in", type: "home", status: 200, robots_allowed: true, response_ms: 100 }],
    skipped_by_robots: 0,
    links_checked: 0,
    products_found: 3,
    images_inspected: 2,
    notes: [],
  },
  findings_dropped: 0,
  ...(marketplace ? { marketplace } : {}),
});

const finding = (check_id: string | null, category: CheckResult["category"], severity: CheckResult["severity"], source: "rule" | "ai" | "ai_image" = "rule", review_status: "pending" | "approved" | "rejected" = "pending") => ({
  id: `${check_id}-${severity}`,
  check_id,
  category,
  severity,
  title: `Problem ${check_id}`,
  recommendation: "Fix it",
  source,
  review_status,
  position: 0,
});

describe("report sections", () => {
  const checks = [
    check("seo_title", "seo", "pass", "high"),
    check("seo_image_alt", "seo", "fail", "medium"),
    check("product_image_count", "product_listing", "fail", "high"),
    check("product_description", "product_listing", "warning", "medium"),
    check("product_price", "product_listing", "unavailable", "high"),
    check("product_price_above_mrp", "product_listing", "unavailable", "critical"),
    check("tech_https", "technical", "pass", "critical"),
    check("ux_search", "user_experience", "fail", "low"),
  ];

  it("puts image checks under image health and scores with the same formula", () => {
    expect(CHECK_SECTION.seo_image_alt).toBe("image_health");
    const s = buildReportSections(report(checks), []);
    const img = s.sections.find((x) => x.key === "image_health")!;
    expect(img.score).toBe(0);
    expect(s.sections.find((x) => x.key === "seo")!.score).toBe(100);
    expect(scoreChecks([check("a", "seo", "warning", "low")])).toBe(50);
  });

  it("marks sections without evidence as not assessed, never guessed", () => {
    const s = buildReportSections(report(checks), []);
    const pricing = s.sections.find((x) => x.key === "pricing_readiness")!;
    expect(pricing.assessed).toBe(false);
    expect(pricing.note).toContain("never estimated");
    const market = s.sections.find((x) => x.key === "marketplace_readiness")!;
    expect(market.assessed).toBe(false);
    expect(s.coverage.notAssessed).toEqual(["Marketplace readiness", "Pricing and competitive readiness"]);
    expect(s.coverage).toMatchObject({ checksRan: 6, checksTotal: 8, percent: 75, sectionsAssessed: 4 });
  });

  it("groups priorities, builds the roadmap and leaves out rejected findings", () => {
    const fs = [
      finding("product_image_count", "product_listing", "high"),
      finding("seo_image_alt", "seo", "medium"),
      finding("ux_search", "user_experience", "low"),
      finding(null, "product_listing", "critical", "ai_image"),
      finding("product_description", "product_listing", "medium", "rule", "rejected"),
    ];
    const s = buildReportSections(report(checks), fs);
    expect(s.priorities.high).toHaveLength(2);
    expect(s.priorities.medium).toHaveLength(1);
    expect(s.priorities.low).toHaveLength(1);
    expect(s.roadmap.map((p) => p.items.length)).toEqual([2, 1, 1]);
    expect(s.sections.find((x) => x.key === "image_health")!.issues.high).toBe(2);
    expect(priorityOf("critical")).toBe("high");
    const names = s.services.map((x) => x.service);
    expect(names).toContain("Listing optimisation (100–250 SKUs)");
    expect(names).toContain("Marketplace launch package");
    expect(names).toContain("Re-audit after fixes");
  });

  it("scores marketplace readiness from uploaded reports", () => {
    const market = {
      marketplaces: [{ marketplace: "amazon" as const, listings: 10, active: 7, not_buyable: 2, out_of_stock: 1, listings_file: "l.csv", sales_file: null, sales_from: null, sales_to: null, monthly_revenue: null, monthly_units: null }],
      monthly_loss: 0,
      monthly_loss_measured: 0,
      monthly_loss_estimated: 0,
      by_kind: [],
      items: [],
      items_omitted: 0,
    } as unknown as WebsiteAuditReport["marketplace"];
    const s = buildReportSections(report(checks, market), []);
    expect(s.sections.find((x) => x.key === "marketplace_readiness")!.score).toBe(70);
    expect(s.services.map((x) => x.service)).toContain("Monthly marketplace management");
  });
});
