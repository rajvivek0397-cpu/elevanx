import { z } from "zod";
import { COMPETITOR_MARKETPLACES, ZONES } from "@/lib/domain/pricing";
import { MAX_PRICING_SHEET_ROWS } from "@/lib/domain/pricing-sheet";

const rupees = (label: string) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .min(0, `${label} can't be negative`)
    .max(9_999_999, `${label} is too large`)
    .transform((n) => Math.round(n * 100) / 100);
const percent = (label: string, max = 100) => z.coerce.number({ error: `${label} must be a number` }).min(0, `${label} can't be negative`).max(max, `${label} is too large`);
const sku = z
  .string()
  .trim()
  .min(1, "SKU is missing")
  .max(64, "SKU is too long")
  .transform((s) => s.toUpperCase());
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const optionalUrl = z
  .string()
  .trim()
  .max(1000)
  .nullish()
  .transform((v) => v || null)
  .refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), "Link must start with http:// or https://");
const optionalDate = z
  .string()
  .trim()
  .nullish()
  .transform((v) => v || null)
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Date must look like 2026-12-11");

const feesSchema = z.object({
  commissionFreeUpTo: rupees("Commission-free limit"),
  defaultCommissionPct: percent("Commission"),
  categoryRates: z.array(z.object({ keyword: z.string().trim().min(1, "Category word is missing").max(60), pct: percent("Category commission") })).max(30),
  fixedFees: z
    .array(z.object({ upTo: rupees("Slab limit").nullable(), fee: rupees("Fixed fee") }))
    .min(1, "Add at least one fixed fee slab")
    .max(12),
  collectionPct: percent("Collection fee"),
  shipping: z.object({ local: z.object({ first500: rupees("Shipping fee"), extra500: rupees("Shipping fee") }), regional: z.object({ first500: rupees("Shipping fee"), extra500: rupees("Shipping fee") }), national: z.object({ first500: rupees("Shipping fee"), extra500: rupees("Shipping fee") }) }),
  checked: z.boolean(),
  checkedOn: optionalDate,
});

export const pricingSettingsSchema = z.object({
  version: z.literal(1),
  amazon: feesSchema,
  flipkart: feesSchema,
  feeGstPct: percent("GST on fees"),
  feeGstClaimable: z.boolean(),
  zone: z.enum(ZONES),
  targetMarginPct: percent("Target margin", 90),
  fallbackGstPct: percent("Default GST rate"),
  tcsPct: percent("TCS", 10),
  tdsPct: percent("TDS", 10),
});

export const saveCostsSchema = z.object({
  brand_id: z.uuid({ error: "Invalid brand" }),
  sku,
  unit_cost: rupees("Unit cost"),
  packaging_cost: rupees("Packaging cost"),
  other_cost: rupees("Other cost"),
});
export type SaveCostsInput = z.infer<typeof saveCostsSchema>;

export const competitorSchema = z.object({
  sku,
  marketplace: z.enum(COMPETITOR_MARKETPLACES),
  competitor: z.string().trim().min(1, "Enter the competitor's name").max(120),
  product: optionalText(300),
  price: z.coerce
    .number({ error: "Price must be a number" })
    .positive("Price must be more than 0")
    .max(9_999_999, "Price is too large")
    .transform((n) => Math.round(n * 100) / 100),
  url: optionalUrl,
  observed_on: optionalDate,
});

export const addCompetitorSchema = competitorSchema.extend({ brand_id: z.uuid({ error: "Invalid brand" }) });
export type AddCompetitorInput = z.infer<typeof addCompetitorSchema>;

export const importPricingSheetSchema = z.object({
  run_id: z.uuid({ error: "Invalid analysis" }),
  costs: z
    .array(z.object({ sku, unit_cost: rupees("Unit cost"), packaging_cost: rupees("Packaging cost"), other_cost: rupees("Other cost") }))
    .max(MAX_PRICING_SHEET_ROWS),
  competitors: z.array(competitorSchema).max(MAX_PRICING_SHEET_ROWS),
  /** Remove earlier competitor prices for the SKUs in the file before adding these. */
  replace_competitors: z.boolean(),
});
export type ImportPricingSheetInput = z.infer<typeof importPricingSheetSchema>;
