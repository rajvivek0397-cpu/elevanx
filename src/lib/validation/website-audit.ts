import { z } from "zod";
import { marketplaceLeakageSchema } from "./marketplace-leakage";
import { severitySchema, WEBSITE_AUDIT_TYPES } from "./audit-report";

// Website Audit Agent (report version 2). Code crawls the site, runs fixed
// rule checks and works out the scores; Claude only explains the measured
// evidence. The same schemas constrain Claude's structured output, validate
// what is stored, and parse stored reports again before they are shown.

export const WEBSITE_CATEGORY_KEYS = ["seo", "product_listing", "user_experience", "conversion", "trust", "technical"] as const;
export type WebsiteCategoryKey = (typeof WEBSITE_CATEGORY_KEYS)[number];
export const websiteCategorySchema = z.enum(WEBSITE_CATEGORY_KEYS);

/** Share of the overall score per category, in percent. A product decision, not an industry benchmark. */
export const WEBSITE_CATEGORY_WEIGHTS: Record<WebsiteCategoryKey, number> = {
  seo: 20,
  product_listing: 25,
  user_experience: 20,
  conversion: 15,
  trust: 10,
  technical: 10,
};

export const WEBSITE_CATEGORY_LABELS: Record<WebsiteCategoryKey, string> = {
  seo: "Website SEO",
  product_listing: "Product listing quality",
  user_experience: "User experience",
  conversion: "Conversion readiness",
  trust: "Trust and policies",
  technical: "Technical performance",
};

export const WEBSITE_CATEGORY_DESCRIPTIONS: Record<WebsiteCategoryKey, string> = {
  seo: "Page titles, descriptions, headings, image alt text, sitemap and indexing.",
  product_listing: "Prices, product photos, descriptions, structured product data and price vs MRP.",
  user_experience: "Mobile setup, broken links and site search.",
  conversion: "Add to cart, stock availability and ways to contact the brand.",
  trust: "Return, shipping, privacy and terms pages.",
  technical: "HTTPS, server response time, page errors and insecure content.",
};

export const CHECK_STATUSES = ["pass", "warning", "fail", "unavailable"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

export const checkResultSchema = z.object({
  id: z.string(),
  category: websiteCategorySchema,
  title: z.string(),
  /** Headline when the check fails or warns. */
  problem: z.string(),
  status: z.enum(CHECK_STATUSES),
  severity: severitySchema,
  /** What was measured, in plain words. For "unavailable", why the check could not run. */
  evidence: z.string(),
  /** Pages the evidence refers to (at most a few). */
  pages: z.array(z.string()),
  /** Plain-language fix used when the AI step does not add its own. */
  recommendation: z.string(),
  /** Why it matters, used when the AI step does not add its own. */
  impact: z.string(),
});
export type CheckResult = z.infer<typeof checkResultSchema>;

export const categoryScoreSchema = z.object({
  category: websiteCategorySchema,
  weight: z.number(),
  score: z.number().int().min(0).max(100).nullable(),
  passed: z.number().int(),
  warnings: z.number().int(),
  failed: z.number().int(),
  unavailable: z.number().int(),
});
export type CategoryScore = z.infer<typeof categoryScoreSchema>;

const levelSchema = z.enum(["high", "medium", "low"]);

/** What Claude returns. It never scores and never decides pass or fail. */
export const websiteAiOutputSchema = z.object({
  summary: z.string().describe("Executive summary for the brand, 3-5 sentences, based only on the checks and observations."),
  interpretations: z
    .array(
      z.object({
        check_id: z.string().describe("id of a failed or warning check from the input."),
        business_impact: z.string().describe("Likely effect on customers or sales, 1-2 sentences, no invented numbers."),
        recommendation: z.string().describe("Concrete, practical fix, 1-2 sentences."),
        severity: severitySchema.describe("Your priority for this issue."),
        confidence: z.number().describe("0 to 1: how sure you are about the impact and fix. Not a measured probability."),
        data_limitations: z.string().describe("What the evidence could not show for this issue, in one short sentence (e.g. 'Only 3 of the product pages were read'). Empty string if nothing."),
      }),
    )
    .describe("One entry per failed or warning check."),
  observations: z
    .array(
      z.object({
        category: websiteCategorySchema,
        severity: severitySchema,
        title: z.string().describe("Short headline, under 90 characters."),
        business_impact: z.string(),
        recommendation: z.string(),
        page_url: z.string().nullable().describe("URL of the crawled page the evidence is from, exactly as given. null for an image observation."),
        image_label: z.string().nullable().describe("Label of the image the observation is about, exactly as given. null for a page observation."),
        evidence_quote: z.string().describe("For a page: words copied exactly from that page's title, description, headings or text. For an image: what you see."),
        confidence: z.number().describe("0 to 1."),
        data_limitations: z.string().describe("What could not be verified for this observation, one short sentence. Empty string if nothing."),
      }),
    )
    .describe("Up to 8 extra business or content issues that the rule checks do not cover, each tied to a page or image."),
  top_actions: z
    .array(
      z.object({
        title: z.string(),
        detail: z.string(),
        category: websiteCategorySchema,
        impact: levelSchema,
        effort: levelSchema,
      }),
    )
    .describe("Up to 5 highest-value fixes, best first."),
  limitations: z.array(z.string()).describe("What could not be judged from the evidence."),
});
export type WebsiteAiOutput = z.infer<typeof websiteAiOutputSchema>;

export const FINDING_SOURCES = ["rule", "ai", "ai_image"] as const;
export type FindingSource = (typeof FINDING_SOURCES)[number];

/** A finding as saved to audit_findings. */
export const websiteFindingSchema = z.object({
  check_id: z.string().nullable(),
  category: websiteCategorySchema,
  severity: severitySchema,
  title: z.string().min(2).max(200),
  business_impact: z.string().max(2000).nullable(),
  recommendation: z.string().max(2000).nullable(),
  evidence: z.string().min(1).max(4000),
  page_url: z.string().max(2000).nullable(),
  source: z.enum(FINDING_SOURCES),
  confidence: z.number().min(0).max(1).nullable(),
  /** What this finding could not check. Shown next to the evidence. */
  data_limitations: z.string().max(1000).nullable(),
});
export type WebsiteFinding = z.infer<typeof websiteFindingSchema>;

export const crawlPageTypeSchema = z.enum(["home", "product", "category", "policy", "contact", "about", "faq", "other"]);
export type CrawlPageType = z.infer<typeof crawlPageTypeSchema>;

/** What is stored in audit_jobs.report for website audits from now on. Findings live in audit_findings. */
export const websiteAuditReportSchema = z.object({
  version: z.literal(2),
  audit_type: z.enum(WEBSITE_AUDIT_TYPES),
  generated_at: z.string(),
  model: z.string().nullable(),
  /** ok: Claude explained the findings. failed: rule findings only, with default wording. */
  ai_status: z.enum(["ok", "failed"]),
  ai_error: z.string().nullable(),
  summary: z.string(),
  overall_score: z.number().int().min(0).max(100).nullable(),
  scoring_method: z.string(),
  categories: z.array(categoryScoreSchema),
  checks: z.array(checkResultSchema),
  top_actions: websiteAiOutputSchema.shape.top_actions,
  limitations: z.array(z.string()),
  crawl: z.object({
    home_url: z.string(),
    robots_txt: z.enum(["found", "not_found", "error"]),
    sitemap_url: z.string().nullable(),
    sitemap_urls: z.number().int(),
    pages: z.array(
      z.object({
        url: z.string(),
        type: crawlPageTypeSchema,
        status: z.number().int().nullable(),
        robots_allowed: z.boolean(),
        response_ms: z.number().int().nullable(),
      }),
    ),
    skipped_by_robots: z.number().int(),
    links_checked: z.number().int(),
    products_found: z.number().int(),
    images_inspected: z.number().int(),
    notes: z.array(z.string()),
  }),
  findings_dropped: z.number().int(),
  marketplace: marketplaceLeakageSchema.optional(),
});
export type WebsiteAuditReport = z.infer<typeof websiteAuditReportSchema>;

export const AUDIT_STAGES = ["queued", "crawling", "checking", "analysing", "scoring", "saving", "done", "failed"] as const;
export type AuditStage = (typeof AUDIT_STAGES)[number];
export const AUDIT_STAGE_LABELS: Record<AuditStage, string> = {
  queued: "Waiting to start",
  crawling: "Reading the website",
  checking: "Running rule checks",
  analysing: "AI is explaining the findings",
  scoring: "Calculating scores",
  saving: "Saving the report",
  done: "Finished",
  failed: "Stopped",
};

export const REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/** Admin edits to one finding. */
export const findingEditSchema = z.object({
  title: z.string().trim().min(2, "Write a short title.").max(200),
  severity: severitySchema,
  business_impact: z.string().trim().max(2000),
  recommendation: z.string().trim().max(2000),
});
