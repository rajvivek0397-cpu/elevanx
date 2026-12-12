import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { trackingFetch } from "@/lib/ai/usage";
import { z } from "zod";
import { auditModelOutputSchema, type AuditModelOutput, type WebsiteAuditType } from "@/lib/validation/audit-report";
import type { PricingAnalysis, CatalogueProduct } from "@/lib/domain/audit-pricing";
import type { AuditEngineConfig } from "./config";
import type { SiteEvidence } from "./collect";
import type { MarketplaceLeakage } from "@/lib/validation/marketplace-leakage";

// Two model calls:
// 1. A fast, low-cost model looks at the product images and pages and writes
//    down plain observations (extraction).
// 2. The stronger model reads those observations plus the measured facts and
//    writes the scored report (analysis).

export const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5", "claude-fable-5-2", "claude-fable-5-1"]);

export class AuditAnalysisError extends Error {}

const imageObservationSchema = z.object({
  label: z.string(),
  quality: z.enum(["good", "fair", "poor"]),
  background: z.string().describe("e.g. plain white, lifestyle, busy, cluttered"),
  shows: z.string().describe("What the image shows: product angle, packaging, model, infographic..."),
  issues: z.array(z.string()).describe("Concrete problems: blurry, low resolution, cropped, watermark, text-heavy, poor lighting..."),
  marketplace_main_image_ready: z.boolean().describe("Would it pass as an Amazon/Flipkart main image (plain white background, product fills frame, no text)?"),
});

const extractionSchema = z.object({
  images: z.array(imageObservationSchema),
  pages: z.array(
    z.object({
      url: z.string(),
      page_type: z.enum(["home", "product", "collection", "other"]),
      content_observations: z.array(z.string()).describe("Facts about titles, descriptions, benefits, specs, size or ingredient info, reviews."),
      ux_observations: z.array(z.string()).describe("Facts about navigation, calls to action, trust signals, offers, stock status."),
    }),
  ),
});
type Extraction = z.infer<typeof extractionSchema>;

const EXTRACTION_SYSTEM = `You extract plain, factual observations from an Indian D2C brand's website for an e-commerce audit.
Only describe what is in the supplied images and page data. Do not score, judge the business, or recommend anything.
Keep each observation short and specific (name the product or page).`;

const ANALYSIS_SYSTEM = `You are the Brand Health Audit agent at ElevanX, an e-commerce accelerator for Indian D2C and retail brands preparing to sell on their own site and on marketplaces such as Amazon, Flipkart, Myntra, Nykaa and Meesho.

Write a brand health report from the evidence supplied. Rules:
- Use only the supplied evidence. Every finding's "evidence" field must point to something in it (a page URL, product, measured number or image observation). Never invent products, prices, reviews, traffic or sales figures.
- All price numbers were measured by code. Quote them as given; do not recompute them.
- Score each area 0-100 (higher is healthier). If the evidence is too thin to judge an area, set assessed=false and score=null and say why in limitations. A basic audit has no catalogue, so judge pricing from the website alone.
- Sales leakage: list the signals you can see (stock-outs, dead ends, missing calls to action, missing trust or policy pages). Never estimate lost revenue, conversion or RTO yourself.
- When measured_marketplace_leakage is supplied, it was worked out by code from the brand's own Amazon and Flipkart seller reports. Add sales_leakage_signals for its biggest items (suppressed or inactive listings, out of stock listings, lost buy box, prices below the price list or above MRP) and quote its rupee figures exactly as given, as "about ₹X a month", saying when a figure is marked as an estimate. Do not add figures up differently, extrapolate to a year, or invent other amounts.
- Marketplace readiness: judge how ready the range and content are for Indian marketplaces (titles, specs, image standards, MRP display, existing marketplace presence). When marketplace reports are supplied, also judge the health of the live listings from them (share of listings active, suppressed, out of stock, buy box).
- Write for a brand's onboarding manager: plain English, specific, actionable. Use ₹ for rupees.
- Severity: critical = blocks sales or breaks the law (e.g. price above MRP); high = clearly costs sales; medium = noticeable gap; low = polish.`;

export function client(config: AuditEngineConfig) {
  return new Anthropic({ apiKey: config.apiKey, timeout: 240_000, maxRetries: 1, fetch: trackingFetch });
}

export function describeApiError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.";
  if (err instanceof Anthropic.PermissionDeniedError) return "The Anthropic API key is not allowed to use this model.";
  if (err instanceof Anthropic.RateLimitError) return "The AI service is busy or the account's limit was reached. Try again in a few minutes.";
  if (err instanceof Anthropic.BadRequestError) {
    if (/credit balance/i.test(err.message)) return "The Anthropic account has no credit left. Add credit in the Anthropic Console.";
    return "The AI service rejected the request.";
  }
  if (err instanceof Anthropic.APIConnectionTimeoutError) return "The AI service took too long to answer.";
  if (err instanceof Anthropic.APIConnectionError) return "Could not reach the AI service.";
  if (err instanceof Anthropic.APIError) return `The AI service returned an error (${err.status ?? "unknown"}).`;
  return "The AI analysis failed.";
}

/** Compact page data for the prompts. */
function pagesForPrompt(evidence: SiteEvidence) {
  return evidence.pages.map((p) => ({
    url: p.url,
    http_status: p.status,
    title: p.title,
    meta_description: p.metaDescription,
    h1: p.h1,
    headings: p.headings,
    word_count: p.wordCount,
    text_excerpt: p.textExcerpt,
    images_on_page: p.images.length,
    images_without_alt_text: p.imagesWithoutAlt,
    product_links_found: p.productLinks.length,
    policy_pages: p.policyLinks,
    marketplace_links: p.marketplaceLinks,
    social_links: p.socialLinks,
    has_add_to_cart: p.hasAddToCart,
    has_search: p.hasSearch,
    out_of_stock_mentions: p.outOfStockMentions,
    contact_signals: p.contactSignals,
    price_mentions: p.priceMentions.slice(0, 12),
  }));
}

async function extract(config: AuditEngineConfig, evidence: SiteEvidence): Promise<Extraction> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  for (const img of evidence.images) {
    content.push({ type: "text", text: `Image: ${img.label} (${img.url})` });
    content.push({ type: "image", source: { type: "base64", media_type: img.mediaType, data: img.base64 } });
  }
  content.push({
    type: "text",
    text: `Pages fetched from the website:\n${JSON.stringify(pagesForPrompt(evidence))}\n\nRecord your observations for every image (use its label) and every page.`,
  });

  try {
    const res = await client(config).beta.messages.parse({
      model: config.extractionModel,
      max_tokens: 8000,
      system: EXTRACTION_SYSTEM,
      output_config: { effort: "low", format: betaZodOutputFormat(extractionSchema) },
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) throw new AuditAnalysisError("The extraction step returned no usable result.");
    return res.parsed_output;
  } catch (err) {
    if (err instanceof AuditAnalysisError) throw err;
    console.error("[audit extraction]", err);
    throw new AuditAnalysisError(describeApiError(err));
  }
}

export type AnalysisInput = {
  brand: { name: string; category: string; country: string };
  websiteUrl: string;
  auditType: WebsiteAuditType;
  evidence: SiteEvidence;
  catalogue: CatalogueProduct[];
  pricing: PricingAnalysis;
  /** Sales leakage from uploaded marketplace reports, or null when there are none. */
  marketplace?: MarketplaceLeakage | null;
};

export async function analyseBrand(config: AuditEngineConfig, input: AnalysisInput): Promise<{ output: AuditModelOutput; extraction: Extraction }> {
  const extraction = await extract(config, input.evidence);
  const { evidence, pricing, catalogue } = input;

  const facts = {
    audit_type: input.auditType,
    brand: input.brand,
    website_url: input.websiteUrl,
    collection_notes: evidence.notes,
    shopify_public_catalog: evidence.shopifyCatalog,
    pages: pagesForPrompt(evidence),
    website_products: {
      count: evidence.websiteProducts.length,
      sample: evidence.websiteProducts.slice(0, 80).map((p) => ({
        name: p.name,
        sku: p.sku,
        price: p.price,
        mrp: p.mrp,
        available: p.available,
        images: p.imageCount,
        description_chars: p.descriptionLength,
        type: p.productType,
      })),
      without_sku: evidence.websiteProducts.filter((p) => !p.sku).length,
      out_of_stock: evidence.websiteProducts.filter((p) => p.available === false).length,
      with_fewer_than_4_images: evidence.websiteProducts.filter((p) => p.imageCount < 4).length,
      with_short_description_under_200_chars: evidence.websiteProducts.filter((p) => p.descriptionLength !== null && p.descriptionLength < 200).length,
    },
    measured_pricing: {
      website_products_with_price: pricing.websiteProductsWithPrice,
      website_price_above_mrp: pricing.websiteAboveMrp.slice(0, 20),
      website_products_without_mrp_shown: pricing.websiteWithoutMrp,
      website_discount_pct: pricing.websiteDiscount,
      ...(input.auditType === "advanced"
        ? {
            catalogue_skus: catalogue.length,
            catalogue_discount_pct: pricing.catalogueDiscount,
            catalogue_skus_found_on_website: pricing.matches.length,
            catalogue_skus_not_found_on_website: pricing.unmatchedCatalogueSkus,
            price_mismatches: pricing.mismatches,
            mismatch_details: pricing.matches.filter((m) => m.issues.length).slice(0, 40),
          }
        : {}),
    },
    ...(input.auditType === "advanced"
      ? {
          catalogue: {
            categories: [...new Set(catalogue.map((c) => c.category).filter(Boolean))],
            skus_without_category: catalogue.filter((c) => !c.category).length,
          },
        }
      : {}),
    ...(input.marketplace
      ? {
          measured_marketplace_leakage: {
            note: "Measured by code from the brand's uploaded Amazon/Flipkart reports. Rupees per 30 days. Quote as given.",
            marketplaces: input.marketplace.marketplaces,
            total_per_month: input.marketplace.monthly_loss,
            from_own_sales_per_month: input.marketplace.monthly_loss_measured,
            estimated_per_month: input.marketplace.monthly_loss_estimated,
            by_problem: input.marketplace.by_kind,
            biggest_items: input.marketplace.items.slice(0, 30),
            more_items_not_shown: Math.max(0, input.marketplace.items.length - 30) + input.marketplace.items_omitted,
            notes: input.marketplace.notes,
          },
        }
      : { measured_marketplace_leakage: null }),
    image_and_page_observations: extraction,
  };

  try {
    const res = await client(config).beta.messages.parse({
      model: config.analysisModel,
      max_tokens: 16000,
      system: ANALYSIS_SYSTEM,
      // If a safety classifier declines, the API re-runs the request on a fallback model.
      ...(FALLBACK_MODELS.has(config.analysisModel) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      output_config: { effort: "high", format: betaZodOutputFormat(auditModelOutputSchema) },
      messages: [{ role: "user", content: `Audit evidence:\n${JSON.stringify(facts)}\n\nWrite the brand health report.` }],
    });
    if (res.stop_reason === "refusal") throw new AuditAnalysisError("The AI declined to analyse this website.");
    if (res.stop_reason === "max_tokens") throw new AuditAnalysisError("The AI report was cut off. Try again.");
    const parsed = auditModelOutputSchema.safeParse(res.parsed_output);
    if (!parsed.success) throw new AuditAnalysisError("The AI report did not have the expected shape.");
    return { output: parsed.data, extraction };
  } catch (err) {
    if (err instanceof AuditAnalysisError) throw err;
    console.error("[audit analysis]", err);
    throw new AuditAnalysisError(describeApiError(err));
  }
}
