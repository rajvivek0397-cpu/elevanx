import { z } from "zod";
import { ADS_MARKETPLACES, ADS_REPORT_TYPES, ADS_SETTING_LIMITS, type AdLine } from "@/lib/domain/ads";
import { MAX_AD_LINES } from "@/lib/domain/ads-sheet";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must look like 2026-12-11");
const text = (max: number) => z.string().trim().max(max).nullable();
const count = z.number().int().min(0).max(10_000_000_000);
const rupees = z.number().min(0).max(10_000_000_000);

const setting = (key: keyof typeof ADS_SETTING_LIMITS) => {
  const { min, max, label } = ADS_SETTING_LIMITS[key];
  return z.coerce
    .number({ error: `${label} must be a number` })
    .int(`${label} must be a whole number`)
    .min(min, `${label} must be at least ${min}`)
    .max(max, `${label} can be at most ${max}`);
};

export const adsSettingsSchema = z.object({
  brand_id: z.uuid({ error: "Invalid brand" }),
  targetAcosPct: setting("targetAcosPct"),
  negateMinClicks: setting("negateMinClicks"),
  negateMinSpend: setting("negateMinSpend"),
  scaleMinOrders: setting("scaleMinOrders"),
});
export type AdsSettingsInput = z.infer<typeof adsSettingsSchema>;

/**
 * Report lines travel as tuples to keep big search term reports small:
 * [campaign, ad group, SKU, product name, search term, targeting, match type, impressions, clicks, spend, orders, sales].
 */
export const adLineTuple = z.tuple([
  text(300),
  text(300),
  z.string().trim().min(1).max(64).transform((s) => s.toUpperCase()).nullable(),
  text(300),
  text(300),
  text(300),
  text(40),
  count,
  count,
  rupees,
  count,
  rupees,
]);
export type AdLineTuple = z.input<typeof adLineTuple>;

export const toAdLineTuple = (l: AdLine): AdLineTuple => [
  l.campaign,
  l.ad_group,
  l.sku,
  l.product_name,
  l.search_term,
  l.targeting,
  l.match_type,
  l.impressions,
  l.clicks,
  l.spend,
  l.orders,
  l.sales,
];

export const importAdsSchema = z
  .object({
    brand_id: z.uuid({ error: "Invalid brand" }),
    marketplace: z.enum(ADS_MARKETPLACES),
    report_type: z.enum(ADS_REPORT_TYPES),
    file_name: z.string().trim().min(1).max(200),
    period_start: isoDate.nullable(),
    period_end: isoDate.nullable(),
    lines: z.array(adLineTuple).min(1, "The file has no report lines.").max(MAX_AD_LINES, `At most ${MAX_AD_LINES.toLocaleString("en-IN")} lines per file. Upload a shorter period.`),
  })
  .refine((v) => !v.period_start || !v.period_end || v.period_start <= v.period_end, { error: "The report's start date is after its end date." });
export type ImportAdsInput = z.infer<typeof importAdsSchema>;
