// Sales leakage in rupees from a brand's own Amazon and Flipkart reports.
// Plain code: every figure is the SKU's sales rate from the uploaded sales
// report (or, when a listing sold nothing in that period, the median selling
// SKU on the same marketplace, marked as an estimate), scaled to 30 days.

import { normalizeSku } from "./format";
import { MARKETPLACE_LABELS, NOT_BUYABLE, periodDays, type ListingStatus, type Marketplace } from "./marketplace-report";
import { LEAKAGE_KINDS, type LeakageItem, type LeakageKind, type MarketplaceLeakage, type MarketplaceSummary } from "@/lib/validation/marketplace-leakage";

export type LeakageListing = {
  sku: string;
  listing_id: string | null;
  title: string | null;
  price: number | null;
  mrp: number | null;
  quantity: number | null;
  status: ListingStatus;
  status_detail: string | null;
};

export type LeakageSale = {
  sku: string;
  listing_id: string | null;
  title: string | null;
  units: number;
  revenue: number | null;
  sessions: number | null;
  buy_box_pct: number | null;
};

export type MarketplaceReports = {
  marketplace: Marketplace;
  listings: { file: string; lines: LeakageListing[] } | null;
  sales: { file: string; from: string; to: string; lines: LeakageSale[] } | null;
};

export type CatalogueItem = { sku: string; name: string; mrp: number; selling_price: number };

/** A buy box share under this is flagged. */
export const BUY_BOX_TARGET = 90;
/** Buy box maths uses at least this share, so a tiny share can't produce a huge figure. */
const BUY_BOX_FLOOR = 25;
/** Most items kept in a stored report. */
export const MAX_LEAKAGE_ITEMS = 60;

const DAYS = 30;
const round = (n: number) => Math.round(n);
const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

function median(values: number[]) {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function analyseMarketplaceLeakage(reports: MarketplaceReports[], catalogue: CatalogueItem[]): MarketplaceLeakage {
  const items: LeakageItem[] = [];
  const notes: string[] = [];
  const summaries: MarketplaceSummary[] = [];
  const cat = new Map(catalogue.map((c) => [normalizeSku(c.sku), c]));

  for (const r of reports) {
    if (!r.listings && !r.sales) continue;
    const label = MARKETPLACE_LABELS[r.marketplace];
    const days = r.sales ? Math.max(1, periodDays(r.sales.from, r.sales.to)) : null;
    const salesBySku = new Map<string, LeakageSale>();
    const salesById = new Map<string, LeakageSale>();
    for (const s of r.sales?.lines ?? []) {
      salesBySku.set(normalizeSku(s.sku), s);
      if (s.listing_id) salesById.set(s.listing_id.toUpperCase(), s);
    }
    const listingBySku = new Map((r.listings?.lines ?? []).map((l) => [normalizeSku(l.sku), l]));
    const saleFor = (l: LeakageListing) => salesBySku.get(normalizeSku(l.sku)) ?? (l.listing_id ? salesById.get(l.listing_id.toUpperCase()) : undefined);
    const priceFor = (sku: string, s?: LeakageSale) =>
      listingBySku.get(sku)?.price ?? cat.get(sku)?.selling_price ?? (s && s.revenue !== null && s.units > 0 ? s.revenue / s.units : null);
    /** Rupees a day from the sales report, or null when it can't be priced. */
    const dailyRevenue = (s: LeakageSale | undefined, sku: string) => {
      if (!s || !days) return null;
      if (s.revenue !== null) return s.revenue / days;
      const p = priceFor(sku, s);
      return p === null ? null : (s.units / days) * p;
    };

    const sellingRates = (r.sales?.lines ?? []).filter((s) => s.units > 0).map((s) => dailyRevenue(s, normalizeSku(s.sku))).filter((v): v is number => v !== null && v > 0);
    const medianDaily = median(sellingRates);
    const totalRevenue = r.sales && days ? r.sales.lines.reduce((a, s) => a + (dailyRevenue(s, normalizeSku(s.sku)) ?? 0), 0) * DAYS : null;
    const totalUnits = r.sales && days ? (r.sales.lines.reduce((a, s) => a + s.units, 0) / days) * DAYS : null;

    for (const l of r.listings?.lines ?? []) {
      const sku = normalizeSku(l.sku);
      const sale = saleFor(l);
      const own = dailyRevenue(sale, sku);
      const title = l.title ?? sale?.title ?? cat.get(sku)?.name ?? null;
      const why = l.status_detail ? ` (${l.status_detail})` : "";

      if (NOT_BUYABLE.includes(l.status) || l.status === "out_of_stock") {
        const kind: LeakageKind = l.status === "out_of_stock" ? "out_of_stock" : "not_buyable";
        const state = kind === "out_of_stock" ? "is out of stock" : `is ${l.status}${why}`;
        if (own && own > 0 && sale && days) {
          items.push({
            kind,
            marketplace: r.marketplace,
            sku,
            title,
            monthly_loss: round(own * DAYS),
            estimated: false,
            detail: `${label} listing ${state}. It sold ${sale.units} units (${rupees(own * days)}) in the ${days}-day sales report, so every month it stays down costs about ${rupees(own * DAYS)}.`,
          });
        } else if (medianDaily && days) {
          items.push({
            kind,
            marketplace: r.marketplace,
            sku,
            title,
            monthly_loss: round(medianDaily * DAYS),
            estimated: true,
            detail: `${label} listing ${state} and sold nothing in the sales report. Valued at your median selling SKU on ${label} (${rupees(medianDaily * DAYS)} a month): an estimate.`,
          });
        } else {
          items.push({
            kind,
            marketplace: r.marketplace,
            sku,
            title,
            monthly_loss: null,
            estimated: false,
            detail: `${label} listing ${state}. Upload a ${label} sales report to put a rupee figure on it.`,
          });
        }
        continue;
      }

      // Buyable listings: price checks against MRP and the brand's price list, and the buy box.
      const c = cat.get(sku);
      const mrp = l.mrp ?? c?.mrp ?? null;
      if (l.price !== null && mrp !== null && mrp > 0 && l.price > mrp + 0.5) {
        items.push({
          kind: "above_mrp",
          marketplace: r.marketplace,
          sku,
          title,
          monthly_loss: null,
          estimated: false,
          detail: `Selling at ${rupees(l.price)} on ${label}, above the MRP of ${rupees(mrp)}. Selling above MRP breaks the Legal Metrology rules: fix it first.`,
        });
      }
      if (l.price !== null && c && c.selling_price > 0 && l.price < c.selling_price * 0.99) {
        const gap = c.selling_price - l.price;
        const monthlyUnits = sale && days ? (sale.units / days) * DAYS : null;
        if (monthlyUnits === null || monthlyUnits > 0) {
          items.push({
            kind: "below_price_list",
            marketplace: r.marketplace,
            sku,
            title,
            monthly_loss: monthlyUnits === null ? null : round(gap * monthlyUnits),
            estimated: false,
            detail:
              `Listed at ${rupees(l.price)} on ${label} against ${rupees(c.selling_price)} in your price list (${rupees(gap)} less per unit)` +
              (monthlyUnits === null ? `. Upload a ${label} sales report to see what it costs a month.` : `. At ${Math.round(monthlyUnits)} units a month that is ${rupees(gap * monthlyUnits)} of margin.`),
          });
        }
      }
      if (sale && sale.buy_box_pct !== null && sale.buy_box_pct < BUY_BOX_TARGET && own && own > 0) {
        const share = Math.max(sale.buy_box_pct, BUY_BOX_FLOOR);
        const lost = own * DAYS * ((100 - share) / share);
        items.push({
          kind: "lost_buy_box",
          marketplace: r.marketplace,
          sku,
          title,
          monthly_loss: round(lost),
          estimated: true,
          detail: `Won the buy box on only ${sale.buy_box_pct}% of page views, so other sellers took the rest of the orders. At your own sales rate that is about ${rupees(lost)} a month: an estimate.`,
        });
      }
    }

    // Business reports have no status, but a buy box figure: check SKUs missing from the listings file too.
    if (!r.listings) {
      for (const s of r.sales?.lines ?? []) {
        const sku = normalizeSku(s.sku);
        const own = dailyRevenue(s, sku);
        if (s.buy_box_pct !== null && s.buy_box_pct < BUY_BOX_TARGET && own && own > 0) {
          const share = Math.max(s.buy_box_pct, BUY_BOX_FLOOR);
          const lost = own * DAYS * ((100 - share) / share);
          items.push({
            kind: "lost_buy_box",
            marketplace: r.marketplace,
            sku,
            title: s.title ?? cat.get(sku)?.name ?? null,
            monthly_loss: round(lost),
            estimated: true,
            detail: `Won the buy box on only ${s.buy_box_pct}% of page views, so other sellers took the rest of the orders. At your own sales rate that is about ${rupees(lost)} a month: an estimate.`,
          });
        }
      }
    }

    if (r.listings) {
      for (const c of catalogue) {
        const sku = normalizeSku(c.sku);
        if (listingBySku.has(sku) || salesBySku.has(sku)) continue;
        items.push({
          kind: "not_listed",
          marketplace: r.marketplace,
          sku,
          title: c.name,
          monthly_loss: null,
          estimated: false,
          detail: `In the brand's catalogue but not in the ${label} listings report.`,
        });
      }
    }

    if (!r.sales) notes.push(`No ${label} sales report yet, so ${label} problems are counted but not valued in rupees.`);
    if (!r.listings) notes.push(`No ${label} listings report yet, so suppressed, inactive and out of stock ${label} listings could not be checked.`);

    const lines = r.listings?.lines ?? [];
    summaries.push({
      marketplace: r.marketplace,
      listings: lines.length,
      active: lines.filter((l) => l.status === "active").length,
      not_buyable: lines.filter((l) => NOT_BUYABLE.includes(l.status)).length,
      out_of_stock: lines.filter((l) => l.status === "out_of_stock").length,
      listings_file: r.listings?.file ?? null,
      sales_file: r.sales?.file ?? null,
      sales_from: r.sales?.from ?? null,
      sales_to: r.sales?.to ?? null,
      monthly_revenue: totalRevenue === null ? null : round(totalRevenue),
      monthly_units: totalUnits === null ? null : round(totalUnits),
    });
  }

  items.sort((a, b) => (b.monthly_loss ?? -1) - (a.monthly_loss ?? -1) || LEAKAGE_KINDS.indexOf(a.kind) - LEAKAGE_KINDS.indexOf(b.kind) || a.sku.localeCompare(b.sku));
  const sum = (list: LeakageItem[]) => list.reduce((a, i) => a + (i.monthly_loss ?? 0), 0);
  if (items.length) notes.push("Monthly figures are each SKU's daily sales rate in the uploaded sales report, times 30.");

  return {
    marketplaces: summaries,
    monthly_loss: sum(items),
    monthly_loss_measured: sum(items.filter((i) => !i.estimated)),
    monthly_loss_estimated: sum(items.filter((i) => i.estimated)),
    by_kind: LEAKAGE_KINDS.map((kind) => {
      const list = items.filter((i) => i.kind === kind);
      return { kind, count: list.length, monthly_loss: sum(list) };
    }).filter((k) => k.count > 0),
    items: items.slice(0, MAX_LEAKAGE_ITEMS),
    items_omitted: Math.max(0, items.length - MAX_LEAKAGE_ITEMS),
    notes,
  };
}
