// Ads & Performance agent: every number is worked out here in plain code
// (spend, sales, ACoS, ROAS, TACoS, CTR, CPC, conversion rate, wasted spend,
// search terms to negate or scale). Pure functions, so the tests can check
// them and Claude only ever interprets the results.

export const ADS_MARKETPLACES = ["amazon", "flipkart"] as const;
export type AdsMarketplace = (typeof ADS_MARKETPLACES)[number];

/**
 * What an uploaded file holds:
 * - campaign: one row per campaign (or ad group), the headline numbers.
 * - product: one row per advertised SKU, ASIN or FSN.
 * - search_term: one row per customer search term (and keyword or target).
 * - total_sales: all sales per SKU, with or without ads (Amazon Business Report,
 *   Flipkart sales report). Needed for TACoS.
 */
export const ADS_REPORT_TYPES = ["campaign", "product", "search_term", "total_sales"] as const;
export type AdsReportType = (typeof ADS_REPORT_TYPES)[number];

export const ADS_MARKETPLACE_LABELS: Record<AdsMarketplace, string> = { amazon: "Amazon Ads", flipkart: "Flipkart Ads" };

export const ADS_REPORT_TYPE_LABELS: Record<AdsReportType, string> = {
  campaign: "Campaign report",
  product: "Advertised product report",
  search_term: "Search term report",
  total_sales: "Total sales (for TACoS)",
};

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export type AdsSettings = {
  version: 1;
  /** ACoS the brand is happy with, in percent of ad sales. */
  targetAcosPct: number;
  /** A search term with this many clicks and no order is a candidate to negate. */
  negateMinClicks: number;
  /** ...or with this much spend (rupees) and no order. */
  negateMinSpend: number;
  /** Orders a term, SKU or campaign needs before it is worth scaling. */
  scaleMinOrders: number;
};

export const DEFAULT_ADS_SETTINGS: AdsSettings = { version: 1, targetAcosPct: 30, negateMinClicks: 15, negateMinSpend: 300, scaleMinOrders: 3 };

export const ADS_SETTING_LIMITS: Record<Exclude<keyof AdsSettings, "version">, { min: number; max: number; label: string; unit: string }> = {
  targetAcosPct: { min: 1, max: 200, label: "Target ACoS", unit: "%" },
  negateMinClicks: { min: 1, max: 1000, label: "Negate after clicks with no order", unit: "clicks" },
  negateMinSpend: { min: 0, max: 100000, label: "…or spend with no order", unit: "₹" },
  scaleMinOrders: { min: 1, max: 100, label: "Orders needed before scaling", unit: "orders" },
};

/** Fills gaps and clamps a stored settings object (it may be from an older version). */
export function normaliseAdsSettings(raw: unknown): AdsSettings {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out = { ...DEFAULT_ADS_SETTINGS };
  for (const key of Object.keys(ADS_SETTING_LIMITS) as (keyof typeof ADS_SETTING_LIMITS)[]) {
    const v = src[key];
    if (typeof v === "number" && Number.isFinite(v)) {
      const { min, max } = ADS_SETTING_LIMITS[key];
      out[key] = Math.min(max, Math.max(min, Math.round(v)));
    }
  }
  return out;
}

/** A search term, SKU or campaign scales when its ACoS is at most this share of the target. */
export const SCALE_ACOS_SHARE = 0.75;

// ---------------------------------------------------------------------------
// Metrics
// ---------------------------------------------------------------------------

export type AdLine = {
  marketplace: AdsMarketplace;
  report_type: AdsReportType;
  campaign: string | null;
  ad_group: string | null;
  sku: string | null;
  product_name: string | null;
  search_term: string | null;
  targeting: string | null;
  match_type: string | null;
  impressions: number;
  clicks: number;
  spend: number;
  orders: number;
  sales: number;
};

export type Counts = { impressions: number; clicks: number; spend: number; orders: number; sales: number };

export type Metrics = Counts & {
  /** Ad spend as a percentage of ad sales. Null without sales. */
  acosPct: number | null;
  /** Ad sales per rupee of spend. Null without spend. */
  roas: number | null;
  ctrPct: number | null;
  cpc: number | null;
  /** Orders per click, in percent. */
  cvrPct: number | null;
};

const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places;
const ratio = (a: number, b: number, scale = 1, places = 2) => (b > 0 ? round((a / b) * scale, places) : null);

export const zeroCounts = (): Counts => ({ impressions: 0, clicks: 0, spend: 0, orders: 0, sales: 0 });

export function addCounts(into: Counts, l: Counts) {
  into.impressions += l.impressions;
  into.clicks += l.clicks;
  into.spend += l.spend;
  into.orders += l.orders;
  into.sales += l.sales;
  return into;
}

export function metricsOf(c: Counts): Metrics {
  const spend = round(c.spend);
  const sales = round(c.sales);
  return {
    impressions: c.impressions,
    clicks: c.clicks,
    spend,
    orders: c.orders,
    sales,
    acosPct: ratio(spend, sales, 100, 1),
    roas: ratio(sales, spend),
    ctrPct: ratio(c.clicks, c.impressions, 100),
    cpc: ratio(spend, c.clicks),
    cvrPct: ratio(c.orders, c.clicks, 100, 1),
  };
}

// ---------------------------------------------------------------------------
// Verdicts
// ---------------------------------------------------------------------------

/** Campaign and SKU verdicts. */
export type AdsStatus = "wasting" | "over_target" | "on_target" | "scale" | "low_data";

export const ADS_STATUS_LABELS: Record<AdsStatus, string> = {
  wasting: "Spending, no sales",
  over_target: "Above target ACoS",
  on_target: "On target",
  scale: "Scale up",
  low_data: "Too little data",
};

export function verdict(m: Metrics, s: AdsSettings): AdsStatus {
  if (m.orders === 0 || m.acosPct === null) return m.spend >= s.negateMinSpend || m.clicks >= s.negateMinClicks * 2 ? "wasting" : "low_data";
  if (m.acosPct > s.targetAcosPct) return "over_target";
  if (m.orders >= s.scaleMinOrders && m.acosPct <= s.targetAcosPct * SCALE_ACOS_SHARE) return "scale";
  return "on_target";
}

export type TermAction = "negate" | "reduce_bid" | "scale" | "harvest" | "watch" | "keep";

export const TERM_ACTION_LABELS: Record<TermAction, string> = {
  negate: "Add as negative",
  reduce_bid: "Lower the bid",
  scale: "Raise bid / budget",
  harvest: "Add as exact keyword",
  watch: "Keep watching",
  keep: "Keep as is",
};

/** An ASIN or FSN target rather than a word someone typed. */
export const isProductTarget = (term: string) => {
  const t = term.trim();
  return /^b0[0-9a-z]{8}$/i.test(t) || /^(?=.*\d)[a-z0-9]{16}$/i.test(t) || /^asin\s*=/i.test(t);
};

export function termAction(m: Metrics, matchType: string | null, term: string, s: AdsSettings): TermAction {
  if (m.orders === 0) return m.clicks >= s.negateMinClicks || m.spend >= s.negateMinSpend ? "negate" : "watch";
  if (m.acosPct !== null && m.acosPct > s.targetAcosPct) return "reduce_bid";
  if (m.orders >= s.scaleMinOrders && m.acosPct !== null && m.acosPct <= s.targetAcosPct * SCALE_ACOS_SHARE) {
    const exact = (matchType ?? "").toLowerCase().includes("exact");
    return exact || isProductTarget(term) ? "scale" : "harvest";
  }
  return "keep";
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

export type AdsUploadInfo = { marketplace: AdsMarketplace; report_type: AdsReportType; period_start: string | null; period_end: string | null };

export type CampaignRow = { marketplace: AdsMarketplace; campaign: string; adGroups: number; metrics: Metrics; status: AdsStatus };

export type SkuRow = {
  marketplace: AdsMarketplace;
  sku: string;
  name: string | null;
  metrics: Metrics;
  status: AdsStatus;
  /** All sales of the SKU on that marketplace, from the total sales file. */
  totalSales: number | null;
  tacosPct: number | null;
  /** Share of the SKU's sales that came from ads. */
  adSalesSharePct: number | null;
};

export type TermRow = {
  marketplace: AdsMarketplace;
  campaign: string | null;
  adGroup: string | null;
  term: string;
  targeting: string | null;
  matchType: string | null;
  metrics: Metrics;
  action: TermAction;
};

export type MarketplaceSummary = {
  marketplace: AdsMarketplace;
  /** Which report the headline numbers come from (the most complete one uploaded). */
  source: AdsReportType | null;
  periodStart: string | null;
  periodEnd: string | null;
  metrics: Metrics;
  totalSales: number | null;
  tacosPct: number | null;
  wastedSpend: number;
};

export type AdsAnalysis = {
  settings: AdsSettings;
  marketplaces: MarketplaceSummary[];
  totals: Metrics & { totalSales: number | null; tacosPct: number | null; wastedSpend: number; wastedSharePct: number | null };
  campaigns: CampaignRow[];
  skus: SkuRow[];
  terms: { negate: TermRow[]; reduceBid: TermRow[]; scale: TermRow[]; counted: number; byAction: Record<TermAction, number> };
  /** Gaps in the uploaded data, worked out in code (missing reports, mismatched dates). */
  notes: string[];
};

/** Headline numbers come from the campaign report, else the product report, else the search term report: one source per marketplace so spend is never counted twice. */
const SOURCE_ORDER: AdsReportType[] = ["campaign", "product", "search_term"];

const dayDiff = (a: string, b: string) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

export function analyseAds(lines: AdLine[], uploads: AdsUploadInfo[], settings: AdsSettings): AdsAnalysis {
  const notes: string[] = [];
  const has = (mk: AdsMarketplace, t: AdsReportType) => lines.some((l) => l.marketplace === mk && l.report_type === t) || uploads.some((u) => u.marketplace === mk && u.report_type === t);
  const period = (mk: AdsMarketplace, t: AdsReportType) => uploads.find((u) => u.marketplace === mk && u.report_type === t) ?? null;

  // --- Campaigns, per marketplace, from that marketplace's headline source.
  const campaigns = new Map<string, { marketplace: AdsMarketplace; campaign: string; adGroups: Set<string>; counts: Counts }>();
  const marketplaces: MarketplaceSummary[] = [];
  const allCounts = zeroCounts();

  // --- Search terms
  const termRows: TermRow[] = [];
  for (const l of lines) {
    if (l.report_type !== "search_term" || !l.search_term) continue;
    const metrics = metricsOf(l);
    termRows.push({
      marketplace: l.marketplace,
      campaign: l.campaign,
      adGroup: l.ad_group,
      term: l.search_term,
      targeting: l.targeting,
      matchType: l.match_type,
      metrics,
      action: termAction(metrics, l.match_type, l.search_term, settings),
    });
  }

  // --- SKUs (advertised product report), with total sales for TACoS.
  const totalBySku = new Map<string, number>();
  const totalByMarketplace = new Map<AdsMarketplace, number>();
  const nameBySku = new Map<string, string>();
  for (const l of lines) {
    if (l.report_type !== "total_sales") continue;
    totalByMarketplace.set(l.marketplace, (totalByMarketplace.get(l.marketplace) ?? 0) + l.sales);
    if (l.sku) totalBySku.set(`${l.marketplace}|${l.sku}`, (totalBySku.get(`${l.marketplace}|${l.sku}`) ?? 0) + l.sales);
    if (l.sku && l.product_name) nameBySku.set(l.sku, l.product_name);
  }
  const skuMap = new Map<string, { marketplace: AdsMarketplace; sku: string; name: string | null; counts: Counts }>();
  for (const l of lines) {
    if (l.report_type !== "product" || !l.sku) continue;
    const key = `${l.marketplace}|${l.sku}`;
    const entry = skuMap.get(key) ?? { marketplace: l.marketplace, sku: l.sku, name: l.product_name, counts: zeroCounts() };
    entry.name ??= l.product_name;
    addCounts(entry.counts, l);
    skuMap.set(key, entry);
  }

  for (const mk of ADS_MARKETPLACES) {
    const source = SOURCE_ORDER.find((t) => has(mk, t)) ?? null;
    const totalSalesRaw = totalByMarketplace.get(mk);
    if (!source && totalSalesRaw === undefined) continue;
    const counts = zeroCounts();
    if (source) {
      for (const l of lines) {
        if (l.marketplace !== mk || l.report_type !== source) continue;
        addCounts(counts, l);
        const name = l.campaign ?? "(no campaign name)";
        const key = `${mk}|${name}`;
        const entry = campaigns.get(key) ?? { marketplace: mk, campaign: name, adGroups: new Set<string>(), counts: zeroCounts() };
        if (l.ad_group) entry.adGroups.add(l.ad_group);
        addCounts(entry.counts, l);
        campaigns.set(key, entry);
      }
    }
    addCounts(allCounts, counts);
    const metrics = metricsOf(counts);
    const totalSales = totalSalesRaw === undefined ? null : round(totalSalesRaw);
    const src = source ? period(mk, source) : null;
    const tot = period(mk, "total_sales");
    if (src?.period_start && tot?.period_start && src.period_end && tot.period_end && (dayDiff(src.period_start, tot.period_start) > 3 || dayDiff(src.period_end, tot.period_end) > 3)) {
      notes.push(`${ADS_MARKETPLACE_LABELS[mk]}: the ads report (${src.period_start} to ${src.period_end}) and the total sales file (${tot.period_start} to ${tot.period_end}) cover different dates, so TACoS is only a rough guide.`);
    }
    // Wasted spend: from search terms when there is a search term report, else whole campaigns with no sales.
    const wastedSpend = has(mk, "search_term")
      ? termRows.filter((t) => t.marketplace === mk && t.action === "negate").reduce((a, t) => a + t.metrics.spend, 0)
      : [...campaigns.values()].filter((c) => c.marketplace === mk && c.counts.orders === 0 && c.counts.spend >= settings.negateMinSpend).reduce((a, c) => a + c.counts.spend, 0);
    marketplaces.push({
      marketplace: mk,
      source,
      periodStart: src?.period_start ?? tot?.period_start ?? null,
      periodEnd: src?.period_end ?? tot?.period_end ?? null,
      metrics,
      totalSales,
      tacosPct: source && totalSales ? ratio(metrics.spend, totalSales, 100, 1) : null,
      wastedSpend: round(wastedSpend),
    });
  }

  const campaignRows: CampaignRow[] = [...campaigns.values()]
    .map((c) => {
      const metrics = metricsOf(c.counts);
      return { marketplace: c.marketplace, campaign: c.campaign, adGroups: c.adGroups.size, metrics, status: verdict(metrics, settings) };
    })
    .sort((a, b) => b.metrics.spend - a.metrics.spend);

  const skuRows: SkuRow[] = [...skuMap.values()]
    .map((s) => {
      const metrics = metricsOf(s.counts);
      const total = totalBySku.get(`${s.marketplace}|${s.sku}`);
      const totalSales = total === undefined ? null : round(total);
      return {
        marketplace: s.marketplace,
        sku: s.sku,
        name: s.name ?? nameBySku.get(s.sku) ?? null,
        metrics,
        status: verdict(metrics, settings),
        totalSales,
        tacosPct: totalSales ? ratio(metrics.spend, totalSales, 100, 1) : null,
        adSalesSharePct: totalSales ? Math.min(100, ratio(metrics.sales, totalSales, 100, 0) ?? 0) : null,
      };
    })
    .sort((a, b) => b.metrics.spend - a.metrics.spend);

  const byAction: Record<TermAction, number> = { negate: 0, reduce_bid: 0, scale: 0, harvest: 0, watch: 0, keep: 0 };
  for (const t of termRows) byAction[t.action] += 1;
  const bySpend = (a: TermRow, b: TermRow) => b.metrics.spend - a.metrics.spend;
  const bySales = (a: TermRow, b: TermRow) => b.metrics.sales - a.metrics.sales;

  const totals = metricsOf(allCounts);
  const salesKnown = marketplaces.filter((m) => m.source && m.totalSales !== null);
  const totalSales = salesKnown.length ? round(salesKnown.reduce((a, m) => a + (m.totalSales ?? 0), 0)) : null;
  const spendWithSales = salesKnown.reduce((a, m) => a + m.metrics.spend, 0);
  const wastedSpend = round(marketplaces.reduce((a, m) => a + m.wastedSpend, 0));

  for (const mk of ADS_MARKETPLACES) {
    if (!marketplaces.some((m) => m.marketplace === mk && m.source)) continue;
    if (!has(mk, "search_term")) notes.push(`${ADS_MARKETPLACE_LABELS[mk]}: no search term report, so search terms to negate or scale can't be found.`);
    if (!has(mk, "product")) notes.push(`${ADS_MARKETPLACE_LABELS[mk]}: no advertised product report, so ACoS per SKU isn't shown.`);
    if (!has(mk, "total_sales")) notes.push(`${ADS_MARKETPLACE_LABELS[mk]}: no total sales file, so TACoS (ad spend against all sales) can't be worked out.`);
  }

  return {
    settings,
    marketplaces,
    totals: {
      ...totals,
      totalSales,
      tacosPct: totalSales ? ratio(spendWithSales, totalSales, 100, 1) : null,
      wastedSpend,
      wastedSharePct: ratio(wastedSpend, totals.spend, 100, 1),
    },
    campaigns: campaignRows,
    skus: skuRows,
    terms: {
      negate: termRows.filter((t) => t.action === "negate").sort(bySpend),
      reduceBid: termRows.filter((t) => t.action === "reduce_bid").sort(bySpend),
      scale: termRows.filter((t) => t.action === "scale" || t.action === "harvest").sort(bySales),
      counted: termRows.length,
      byAction,
    },
    notes,
  };
}
