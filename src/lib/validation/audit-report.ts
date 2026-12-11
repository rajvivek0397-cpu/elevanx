import { z } from "zod";
import { marketplaceLeakageSchema } from "./marketplace-leakage";

// Shape of a Brand Health Audit report. The same schema constrains Claude's
// structured output, validates it before it is stored, and parses it again
// when a stored report is shown, so a bad row can never break the page.

export const AUDIT_AREA_KEYS = ["website_ux", "product_content", "image_quality", "pricing_strategy", "marketplace_readiness"] as const;
export type AuditAreaKey = (typeof AUDIT_AREA_KEYS)[number];

export const AUDIT_AREA_LABELS: Record<AuditAreaKey, string> = {
  website_ux: "Website and UX",
  product_content: "Product content",
  image_quality: "Image quality",
  pricing_strategy: "Pricing strategy",
  marketplace_readiness: "Marketplace readiness",
};

export const AUDIT_AREA_DESCRIPTIONS: Record<AuditAreaKey, string> = {
  website_ux: "Navigation, mobile experience, search, trust signals and the path to checkout.",
  product_content: "Titles, descriptions, benefits, specifications and listing gaps.",
  image_quality: "Image count, resolution, angles, backgrounds and storytelling.",
  pricing_strategy: "MRP and selling price on the website, discounts, and consistency with the catalogue.",
  marketplace_readiness: "How ready the range is for Amazon, Flipkart and other marketplaces, and the health of live listings when their reports are uploaded.",
};

export const AUDIT_TYPES = ["basic", "advanced", "launch"] as const;
export type AuditType = (typeof AUDIT_TYPES)[number];
/** Audit types that read a website. */
export const WEBSITE_AUDIT_TYPES = ["basic", "advanced"] as const;
export type WebsiteAuditType = (typeof WEBSITE_AUDIT_TYPES)[number];
export const AUDIT_TYPE_LABELS: Record<AuditType, string> = { basic: "Basic", advanced: "Advanced", launch: "Launch readiness" };
export const AUDIT_TYPE_DESCRIPTIONS: Record<AuditType, string> = {
  basic: "Website only. Good for a first look or a prospect.",
  advanced: "Website plus the brand's product catalogue in ElevanX, with price checks against each SKU.",
  launch: "For brands not online yet. Checks documents, catalogue, photos and margins, and plans the marketplace launch.",
};

export const severitySchema = z.enum(["critical", "high", "medium", "low"]);
export type Severity = z.infer<typeof severitySchema>;
const levelSchema = z.enum(["high", "medium", "low"]);

export const auditFindingSchema = z.object({
  severity: severitySchema,
  title: z.string().describe("Short headline of the problem, under 90 characters."),
  detail: z.string().describe("What is wrong and why it costs sales, in 1-3 sentences."),
  evidence: z.string().describe("The specific observation from the supplied evidence (page URL, product, value). Never invented."),
  recommendation: z.string().describe("The concrete fix, in 1-2 sentences."),
});
export type AuditFinding = z.infer<typeof auditFindingSchema>;

export const auditAreaSchema = z.object({
  assessed: z.boolean().describe("false when the evidence was not enough to judge this area."),
  score: z
    .number()
    .int()
    .min(0)
    .max(100)
    .nullable()
    .describe("0-100, higher is healthier. null when assessed is false."),
  summary: z.string().describe("Two or three sentences on the state of this area."),
  findings: z.array(auditFindingSchema).describe("Most severe first. Empty when nothing was found or the area was not assessed."),
});
export type AuditArea = z.infer<typeof auditAreaSchema>;

export const auditActionSchema = z.object({
  title: z.string(),
  detail: z.string(),
  area: z.enum(AUDIT_AREA_KEYS),
  impact: levelSchema,
  effort: levelSchema,
});

/** What the model returns. */
export const auditModelOutputSchema = z.object({
  summary: z.string().describe("Executive summary for the brand's onboarding manager, 3-5 sentences."),
  areas: z.object({
    website_ux: auditAreaSchema,
    product_content: auditAreaSchema,
    image_quality: auditAreaSchema,
    pricing_strategy: auditAreaSchema,
    marketplace_readiness: auditAreaSchema,
  }),
  sales_leakage_signals: z
    .array(auditFindingSchema)
    .describe(
      "Places the brand is likely losing sales (stock-outs, broken paths, weak calls to action, and marketplace listing problems). Quote rupee figures only from measured_marketplace_leakage; never estimate lost revenue yourself.",
    ),
  top_actions: z.array(auditActionSchema).describe("Up to 5 highest-value fixes, best first."),
  limitations: z.array(z.string()).describe("What could not be checked and why."),
});
export type AuditModelOutput = z.infer<typeof auditModelOutputSchema>;

/** Facts the engine measured itself, stored next to the model's assessment. */
export const auditEvidenceSummarySchema = z.object({
  pages: z.array(z.object({ url: z.string(), title: z.string().nullable(), status: z.number().int() })),
  website_products_found: z.number().int().min(0),
  catalogue_products: z.number().int().min(0),
  matched_products: z.number().int().min(0),
  price_mismatches: z.number().int().min(0),
  images_reviewed: z.number().int().min(0),
  shopify_catalog: z.boolean(),
});
export type AuditEvidenceSummary = z.infer<typeof auditEvidenceSummarySchema>;

/** What is stored in audit_jobs.report. */
export const auditReportSchema = auditModelOutputSchema.extend({
  version: z.literal(1),
  audit_type: z.enum(WEBSITE_AUDIT_TYPES),
  models: z.object({ extraction: z.string(), analysis: z.string() }),
  generated_at: z.string(),
  evidence: auditEvidenceSummarySchema,
  /** Sales leakage worked out from uploaded Amazon and Flipkart reports. Absent on older reports or when none were uploaded. */
  marketplace: marketplaceLeakageSchema.optional(),
});
export type AuditReport = z.infer<typeof auditReportSchema>;

/** Overall score: the mean of the areas that could be assessed, or null. */
export function overallScore(areas: Record<string, AuditArea>): number | null {
  const scores = Object.values(areas).filter((a) => a.assessed && a.score !== null).map((a) => a.score as number);
  if (!scores.length) return null;
  return Math.round(scores.reduce((s, n) => s + n, 0) / scores.length);
}

export function scoreBand(score: number | null): "good" | "fair" | "poor" | "none" {
  if (score === null) return "none";
  if (score >= 75) return "good";
  if (score >= 50) return "fair";
  return "poor";
}
