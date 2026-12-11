// Deterministic price checks for the Brand Health Audit. Numbers are worked
// out here in plain code; the AI only interprets the results.

import type { WebsiteProduct } from "@/lib/audit-engine/extract";

export type CatalogueProduct = { sku: string; name: string; category: string | null; mrp: number; selling_price: number };

export type PriceMatch = {
  sku: string;
  catalogueName: string;
  websiteName: string;
  websiteUrl: string | null;
  matchedBy: "sku" | "name";
  catalogueMrp: number;
  catalogueSellingPrice: number;
  websitePrice: number | null;
  websiteMrp: number | null;
  issues: string[];
};

export type PricingAnalysis = {
  websiteProductsWithPrice: number;
  websiteAboveMrp: { name: string; url: string | null; price: number; mrp: number }[];
  websiteWithoutMrp: number;
  websiteDiscount: { min: number; max: number; median: number } | null;
  catalogueDiscount: { min: number; max: number; median: number } | null;
  matches: PriceMatch[];
  mismatches: number;
  unmatchedCatalogueSkus: number;
};

const PRICE_TOLERANCE = 1; // ₹1, to absorb rounding

export const normaliseSku = (s: string) => s.trim().toUpperCase().replace(/[\s_]+/g, "-");
export const normaliseName = (s: string) =>
  s
    .toLowerCase()
    .replace(/\(.*?\)/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function discountPct(mrp: number, price: number): number {
  if (!(mrp > 0)) return 0;
  return Math.round(((mrp - price) / mrp) * 1000) / 10;
}

function spread(values: number[]) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 ? s[mid] : Math.round(((s[mid - 1] + s[mid]) / 2) * 10) / 10;
  return { min: s[0], max: s[s.length - 1], median };
}

export function analysePricing(website: WebsiteProduct[], catalogue: CatalogueProduct[]): PricingAnalysis {
  const priced = website.filter((p) => p.price !== null && p.price > 0);
  const websiteAboveMrp = priced
    .filter((p) => p.mrp !== null && p.mrp > 0 && (p.price as number) > p.mrp + PRICE_TOLERANCE)
    .map((p) => ({ name: p.name, url: p.url, price: p.price as number, mrp: p.mrp as number }));
  const withMrp = priced.filter((p) => p.mrp !== null && p.mrp >= (p.price as number));

  const bySku = new Map<string, WebsiteProduct>();
  const byName = new Map<string, WebsiteProduct>();
  for (const p of priced) {
    if (p.sku) bySku.set(normaliseSku(p.sku), p);
    const n = normaliseName(p.name);
    if (n && !byName.has(n)) byName.set(n, p);
  }

  const matches: PriceMatch[] = [];
  for (const c of catalogue) {
    let w = bySku.get(normaliseSku(c.sku));
    let matchedBy: PriceMatch["matchedBy"] = "sku";
    if (!w) {
      w = byName.get(normaliseName(c.name));
      matchedBy = "name";
    }
    if (!w) continue;
    const issues: string[] = [];
    if (w.price !== null && Math.abs(w.price - c.selling_price) > PRICE_TOLERANCE)
      issues.push(`Website price ₹${w.price} differs from catalogue selling price ₹${c.selling_price}`);
    if (w.mrp !== null && Math.abs(w.mrp - c.mrp) > PRICE_TOLERANCE) issues.push(`Website MRP ₹${w.mrp} differs from catalogue MRP ₹${c.mrp}`);
    if (w.mrp === null && c.mrp > c.selling_price + PRICE_TOLERANCE) issues.push(`Website shows no MRP, so the ${discountPct(c.mrp, c.selling_price)}% discount is not visible`);
    if (w.price !== null && w.price > c.mrp + PRICE_TOLERANCE) issues.push(`Website price ₹${w.price} is above the catalogue MRP ₹${c.mrp}`);
    matches.push({
      sku: c.sku,
      catalogueName: c.name,
      websiteName: w.name,
      websiteUrl: w.url,
      matchedBy,
      catalogueMrp: c.mrp,
      catalogueSellingPrice: c.selling_price,
      websitePrice: w.price,
      websiteMrp: w.mrp,
      issues,
    });
  }

  return {
    websiteProductsWithPrice: priced.length,
    websiteAboveMrp,
    websiteWithoutMrp: priced.length - withMrp.length,
    websiteDiscount: spread(withMrp.map((p) => discountPct(p.mrp as number, p.price as number))),
    catalogueDiscount: spread(catalogue.map((c) => discountPct(c.mrp, c.selling_price))),
    matches,
    mismatches: matches.filter((m) => m.issues.length).length,
    unmatchedCatalogueSkus: catalogue.length - matches.length,
  };
}
