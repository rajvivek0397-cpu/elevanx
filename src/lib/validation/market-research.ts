import { z } from "zod";
import { MAX_RESEARCH_LINES, RESEARCH_MARKETPLACES, type CompetitorListing, type KeywordLine } from "@/lib/domain/market-research";
import { emptyToUndefined } from "./shared";

const optionalText = (label: string, max: number) =>
  z.preprocess(emptyToUndefined, z.string().trim().max(max, `Keep ${label} under ${max} characters`).optional()).transform((v) => v ?? null);

const optionalRupees = (label: string) =>
  z
    .preprocess(
      emptyToUndefined,
      z.coerce
        .number({ error: `${label} must be a number` })
        .min(0, `${label} can't be negative`)
        .max(9_999_999, `${label} is too large`)
        .transform((n) => Math.round(n * 100) / 100)
        .optional(),
    )
    .transform((v) => v ?? null);

/** The research brief, typed in per brand. */
export const researchBriefSchema = z
  .object({
    brand_id: z.uuid({ error: "Invalid brand" }),
    focus: optionalText("the product focus", 200),
    target_marketplaces: z.array(z.enum(RESEARCH_MARKETPLACES)).min(1, "Pick at least one marketplace").max(15),
    price_min: optionalRupees("Lowest price"),
    price_max: optionalRupees("Highest price"),
    known_competitors: optionalText("the competitor list", 500),
    notes: optionalText("the notes", 1000),
    web_research: z.boolean(),
  })
  .refine((v) => v.price_min === null || v.price_max === null || v.price_min <= v.price_max, { message: "The lowest price must be below the highest price.", path: ["price_min"] });
export type ResearchBriefInput = z.infer<typeof researchBriefSchema>;

const text = (max: number) => z.string().trim().max(max).nullable();
const rupees = z.number().positive().max(9_999_999.99).nullable();
const count = (max: number) => z.number().int().min(0).max(max).nullable();

/** [competitor, title, product id, price, MRP, rating, reviews, sales rank, monthly units, monthly revenue, URL] */
export const listingTuple = z.tuple([
  text(120),
  text(300),
  text(64),
  rupees,
  rupees,
  z.number().min(0).max(5).nullable(),
  count(100_000_000),
  z.number().int().min(1).max(100_000_000).nullable(),
  count(100_000_000),
  z.number().min(0).max(999_999_999_999).nullable(),
  z.string().max(1000).regex(/^https?:\/\//i).nullable(),
]);
/** [keyword, search volume, search rank, impressions, clicks, purchases, competing products] */
export const keywordTuple = z.tuple([
  z.string().trim().min(1).max(300),
  count(10_000_000_000),
  z.number().int().min(1).max(100_000_000).nullable(),
  count(1e15),
  count(1e15),
  count(1e15),
  count(100_000_000),
]);

export const toListingTuple = (l: CompetitorListing): z.input<typeof listingTuple> => [
  l.competitor,
  l.title,
  l.product_id,
  l.price,
  l.mrp,
  l.rating,
  l.reviews,
  l.sales_rank,
  l.monthly_units,
  l.monthly_revenue,
  l.url,
];
export const toKeywordTuple = (k: KeywordLine): z.input<typeof keywordTuple> => [k.keyword, k.search_volume, k.search_rank, k.impressions, k.clicks, k.purchases, k.competing_products];

const base = {
  brand_id: z.uuid({ error: "Invalid brand" }),
  marketplace: z.enum(RESEARCH_MARKETPLACES),
  file_name: z.string().trim().min(1).max(200),
};

export const importResearchSchema = z.discriminatedUnion("kind", [
  z.object({ ...base, kind: z.literal("competitors"), lines: z.array(listingTuple).min(1, "The file has no usable lines.").max(MAX_RESEARCH_LINES, `At most ${MAX_RESEARCH_LINES} lines per file.`) }),
  z.object({ ...base, kind: z.literal("keywords"), lines: z.array(keywordTuple).min(1, "The file has no usable lines.").max(MAX_RESEARCH_LINES, `At most ${MAX_RESEARCH_LINES} lines per file.`) }),
]);
export type ImportResearchInput = z.infer<typeof importResearchSchema>;
