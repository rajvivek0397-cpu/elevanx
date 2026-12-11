// Launch readiness: the plain-code half. Margins per marketplace and
// catalogue facts are worked out here; Claude only interprets them.

import { billableWeight, breakdownAt, MARKETPLACES, MARKETPLACE_LABELS, type PricingSettings, type SkuCosts } from "./pricing";

export type LaunchSku = {
  sku: string;
  name: string;
  category?: string;
  mrp?: number;
  sellingPrice?: number;
  gstRate?: number;
  weight?: string;
  dimensions?: string;
  costs?: SkuCosts;
};

export type MarketplaceMargins = {
  marketplace: string;
  skusPriced: number;
  medianMarginPct: number | null;
  lossMaking: number;
  belowTarget: number;
  targetMarginPct: number;
  worst: { sku: string; name: string; price: number; profit: number; marginPct: number }[];
};

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 10) / 10;
};

/** Profit per SKU at its planned selling price on each marketplace, for SKUs with costs. */
export function marginsByMarketplace(skus: LaunchSku[], settings: PricingSettings): MarketplaceMargins[] {
  const priced = skus.filter((s) => s.sellingPrice && s.sellingPrice > 0 && s.costs);
  return MARKETPLACES.map((mp) => {
    const rows = priced.map((s) => {
      const b = breakdownAt(s.sellingPrice as number, s, s.costs as SkuCosts, billableWeight(s.weight, s.dimensions).kg, mp, settings);
      return { sku: s.sku, name: s.name, price: b.price, profit: b.profit, marginPct: b.marginPct };
    });
    return {
      marketplace: MARKETPLACE_LABELS[mp],
      skusPriced: rows.length,
      medianMarginPct: median(rows.map((r) => r.marginPct)),
      lossMaking: rows.filter((r) => r.profit < 0).length,
      belowTarget: rows.filter((r) => r.marginPct < settings.targetMarginPct).length,
      targetMarginPct: settings.targetMarginPct,
      worst: [...rows].sort((a, b) => a.marginPct - b.marginPct).slice(0, 5),
    };
  });
}

export type CatalogueFacts = {
  skus: number;
  categories: { name: string; count: number }[];
  withMrp: number;
  withSellingPrice: number;
  sellingAboveMrp: number;
  medianDiscountPct: number | null;
  missingWeight: number;
  missingGstRate: number;
  withCosts: number;
};

export function catalogueFacts(skus: LaunchSku[]): CatalogueFacts {
  const cats = new Map<string, number>();
  for (const s of skus) {
    const c = s.category?.trim() || "Uncategorised";
    cats.set(c, (cats.get(c) ?? 0) + 1);
  }
  const both = skus.filter((s) => s.mrp && s.sellingPrice);
  return {
    skus: skus.length,
    categories: [...cats].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 15),
    withMrp: skus.filter((s) => s.mrp).length,
    withSellingPrice: skus.filter((s) => s.sellingPrice).length,
    sellingAboveMrp: both.filter((s) => (s.sellingPrice as number) > (s.mrp as number)).length,
    medianDiscountPct: median(both.map((s) => Math.round((((s.mrp as number) - (s.sellingPrice as number)) / (s.mrp as number)) * 1000) / 10)),
    missingWeight: skus.filter((s) => !s.weight).length,
    missingGstRate: skus.filter((s) => s.gstRate === undefined).length,
    withCosts: skus.filter((s) => s.costs).length,
  };
}
