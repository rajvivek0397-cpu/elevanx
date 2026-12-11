import { z } from "zod";
import { auditAreaSchema, auditFindingSchema } from "./audit-report";

// Launch readiness audit: for brands with no website and no marketplace
// listings yet. The admin answers a short checklist; the engine adds the
// catalogue and margin numbers; Claude scores readiness and plans the launch.

// ---------------------------------------------------------------------------
// Checklist answers (entered when the audit is requested)
// ---------------------------------------------------------------------------

export const LAUNCH_MARKETPLACES = ["amazon", "flipkart", "myntra", "nykaa", "meesho", "ajio", "jiomart"] as const;
export type LaunchMarketplace = (typeof LAUNCH_MARKETPLACES)[number];
export const LAUNCH_MARKETPLACE_LABELS: Record<LaunchMarketplace, string> = {
  amazon: "Amazon.in",
  flipkart: "Flipkart",
  myntra: "Myntra",
  nykaa: "Nykaa",
  meesho: "Meesho",
  ajio: "AJIO",
  jiomart: "JioMart",
};

type Choice<T extends string> = { value: T; label: string };
const choices = <const T extends string>(...c: Choice<T>[]) => c;

export const LAUNCH_QUESTIONS = {
  gst: { label: "GST registration", options: choices({ value: "registered", label: "Registered (has GSTIN)" }, { value: "applied", label: "Applied, not received" }, { value: "no", label: "Not registered" }) },
  trademark: { label: "Brand trademark", options: choices({ value: "registered", label: "Registered" }, { value: "applied", label: "Applied (TM)" }, { value: "no", label: "None" }) },
  licences: {
    label: "Category licences (FSSAI, BIS, drug or cosmetic licence…)",
    options: choices({ value: "have", label: "Has the ones needed" }, { value: "missing", label: "Some are missing" }, { value: "not_needed", label: "None needed" }, { value: "unsure", label: "Not sure" }),
  },
  barcodes: { label: "Barcodes (EAN/GTIN) on products", options: choices({ value: "all", label: "All products" }, { value: "some", label: "Some products" }, { value: "none", label: "None" }) },
  photos: { label: "Product photos", options: choices({ value: "professional", label: "Professional, white background" }, { value: "basic", label: "Basic / phone photos" }, { value: "none", label: "None yet" }) },
  packaging: {
    label: "Packaging labels (MRP, net quantity, maker, date)",
    options: choices({ value: "compliant", label: "Complete on every pack" }, { value: "unsure", label: "Not sure" }, { value: "no", label: "Incomplete" }),
  },
  fulfilment: {
    label: "Who will pack and ship orders?",
    options: choices({ value: "self", label: "Brand ships itself" }, { value: "marketplace", label: "Marketplace warehouse (FBA, Smart)" }, { value: "undecided", label: "Undecided" }),
  },
} as const;

export type LaunchQuestionKey = keyof typeof LAUNCH_QUESTIONS;
export const LAUNCH_QUESTION_KEYS = Object.keys(LAUNCH_QUESTIONS) as LaunchQuestionKey[];

const answer = <K extends LaunchQuestionKey>(key: K) =>
  z.enum(LAUNCH_QUESTIONS[key].options.map((o) => o.value) as [string, ...string[]], { error: `Answer "${LAUNCH_QUESTIONS[key].label}"` });

export const launchInputsSchema = z.object({
  gst: answer("gst"),
  trademark: answer("trademark"),
  licences: answer("licences"),
  barcodes: answer("barcodes"),
  photos: answer("photos"),
  packaging: answer("packaging"),
  fulfilment: answer("fulfilment"),
  target_marketplaces: z.array(z.enum(LAUNCH_MARKETPLACES)).max(LAUNCH_MARKETPLACES.length).default([]),
  notes: z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(1000, "Keep notes under 1,000 characters").optional()),
});
export type LaunchInputs = z.infer<typeof launchInputsSchema>;

export function launchAnswerLabel(key: LaunchQuestionKey, value: string) {
  return LAUNCH_QUESTIONS[key].options.find((o) => o.value === value)?.label ?? value;
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

export const LAUNCH_AREA_KEYS = ["business_compliance", "catalogue_data", "content_images", "pricing_margins", "operations"] as const;
export type LaunchAreaKey = (typeof LAUNCH_AREA_KEYS)[number];
export const LAUNCH_AREA_LABELS: Record<LaunchAreaKey, string> = {
  business_compliance: "Business and compliance",
  catalogue_data: "Catalogue data",
  content_images: "Content and images",
  pricing_margins: "Pricing and margins",
  operations: "Fulfilment and operations",
};
export const LAUNCH_AREA_DESCRIPTIONS: Record<LaunchAreaKey, string> = {
  business_compliance: "GST, trademark, category licences and packaging labels needed to open seller accounts.",
  catalogue_data: "Whether each SKU has the attributes marketplaces require: HSN, GST, weight, barcode, specs.",
  content_images: "Titles, descriptions, bullet points and product photos.",
  pricing_margins: "MRP, selling price and what is left after marketplace fees and costs.",
  operations: "Packing, shipping, stock and returns readiness.",
};

const levelSchema = z.enum(["high", "medium", "low"]);

export const launchModelOutputSchema = z.object({
  summary: z.string().describe("Executive summary for the brand owner, 3-5 sentences: how ready they are and what to do first."),
  ready_in_weeks: z.number().int().min(0).max(52).nullable().describe("Realistic weeks until the first listing can go live, or null if it can't be estimated."),
  areas: z.object({
    business_compliance: auditAreaSchema,
    catalogue_data: auditAreaSchema,
    content_images: auditAreaSchema,
    pricing_margins: auditAreaSchema,
    operations: auditAreaSchema,
  }),
  channel_plan: z
    .array(
      z.object({
        marketplace: z.enum(LAUNCH_MARKETPLACES),
        fit: levelSchema,
        recommended_order: z.number().int().min(1).max(10).describe("1 = launch here first."),
        reason: z.string(),
        requirements: z.array(z.string()).describe("What this marketplace needs that the brand does not have yet."),
      }),
    )
    .describe("The marketplaces worth considering for this brand, best first. Usually 2-4."),
  launch_plan: z
    .array(z.object({ phase: z.string().describe('e.g. "Weeks 1-2"'), title: z.string(), steps: z.array(z.string()) }))
    .describe("3-5 phases from today to the first sales."),
  top_actions: z.array(
    z.object({ title: z.string(), detail: z.string(), area: z.enum(LAUNCH_AREA_KEYS), impact: levelSchema, effort: levelSchema }),
  ),
  blockers: z.array(auditFindingSchema).describe("Anything that stops the brand from listing at all. Empty if none."),
  limitations: z.array(z.string()),
});
export type LaunchModelOutput = z.infer<typeof launchModelOutputSchema>;

export const launchEvidenceSchema = z.object({
  catalogue_skus: z.number().int().min(0),
  product_analysis: z.object({ file: z.string(), skus: z.number().int(), average_readiness: z.number(), ready_to_list: z.number().int() }).nullable(),
  skus_with_costs: z.number().int().min(0),
  marketplaces_priced: z.array(z.string()),
});

export const launchReportSchema = launchModelOutputSchema.extend({
  version: z.literal(1),
  audit_type: z.literal("launch"),
  models: z.object({ analysis: z.string() }),
  generated_at: z.string(),
  inputs: launchInputsSchema,
  evidence: launchEvidenceSchema,
});
export type LaunchReport = z.infer<typeof launchReportSchema>;
