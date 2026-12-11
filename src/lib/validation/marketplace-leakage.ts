import { z } from "zod";
import { MARKETPLACES } from "@/lib/domain/marketplace-report";

// Sales leakage worked out by plain code from uploaded Amazon and Flipkart
// reports. Stored inside an audit report, and parsed again when shown.

export const LEAKAGE_KINDS = ["not_buyable", "out_of_stock", "lost_buy_box", "below_price_list", "above_mrp", "not_listed"] as const;
export type LeakageKind = (typeof LEAKAGE_KINDS)[number];

export const LEAKAGE_KIND_LABELS: Record<LeakageKind, string> = {
  not_buyable: "Suppressed or inactive listings",
  out_of_stock: "Out of stock listings",
  lost_buy_box: "Lost buy box",
  below_price_list: "Selling below your price list",
  above_mrp: "Price above MRP",
  not_listed: "Catalogue SKUs not listed",
};

export const leakageItemSchema = z.object({
  kind: z.enum(LEAKAGE_KINDS),
  marketplace: z.enum(MARKETPLACES),
  sku: z.string(),
  title: z.string().nullable(),
  /** Rupees lost per 30 days. null when it can't be put in rupees. */
  monthly_loss: z.number().nullable(),
  /** true when the figure is an estimate (no sales of its own, or buy box maths) rather than the SKU's own sales rate. */
  estimated: z.boolean(),
  detail: z.string(),
});
export type LeakageItem = z.infer<typeof leakageItemSchema>;

export const marketplaceSummarySchema = z.object({
  marketplace: z.enum(MARKETPLACES),
  listings: z.number().int(),
  active: z.number().int(),
  not_buyable: z.number().int(),
  out_of_stock: z.number().int(),
  listings_file: z.string().nullable(),
  sales_file: z.string().nullable(),
  sales_from: z.string().nullable(),
  sales_to: z.string().nullable(),
  /** Sales in the report, scaled to 30 days. */
  monthly_revenue: z.number().nullable(),
  monthly_units: z.number().nullable(),
});
export type MarketplaceSummary = z.infer<typeof marketplaceSummarySchema>;

export const marketplaceLeakageSchema = z.object({
  marketplaces: z.array(marketplaceSummarySchema),
  monthly_loss: z.number(),
  monthly_loss_measured: z.number(),
  monthly_loss_estimated: z.number(),
  by_kind: z.array(z.object({ kind: z.enum(LEAKAGE_KINDS), count: z.number().int(), monthly_loss: z.number() })),
  items: z.array(leakageItemSchema),
  /** Items left out of `items` to keep the stored report small. */
  items_omitted: z.number().int(),
  notes: z.array(z.string()),
});
export type MarketplaceLeakage = z.infer<typeof marketplaceLeakageSchema>;
