// The dashboard's per-brand health overview: the headline figure from each
// agent, and a plain-code rating of what needs attention first. No database
// or Claude calls here, so it can be tested on its own.

/** One agent's part of a brand's overview. */
export type Section<T> = { state: "ok"; data: T } | { state: "empty" } | { state: "error"; message: string };

export type AuditPart = { id: string; score: number | null; type: "basic" | "advanced" | "launch"; completedAt: string | null };

export type LeakagePart = {
  /** Rupees lost per 30 days. */
  monthlyLoss: number;
  /** Marketplace sales per 30 days, when a sales report was uploaded. */
  monthlyRevenue: number | null;
  issues: number;
  /** The kind of leakage that costs the most, for the one-line summary. */
  topKind: { label: string; count: number; monthlyLoss: number } | null;
};

export type StockPart = {
  skuCount: number;
  outOfStock: number;
  runningOut: number;
  reorder: number;
  highAlerts: number;
  otherAlerts: number;
  topAlert: { sku: string; message: string } | null;
};

export type AdsPart = {
  spend: number;
  adSales: number;
  acosPct: number | null;
  targetAcosPct: number;
  wastedSpend: number;
  wastedSharePct: number | null;
  wastingCampaigns: number;
  negateTerms: number;
};

export type PricingPart = {
  runId: string;
  skuCount: number;
  withCost: number;
  lossMaking: number;
  belowTarget: number;
  averageMarginPct: number | null;
  targetMarginPct: number;
};

export type PerformancePart = {
  /** Marketplace sales per 30 days, latest period. */
  monthlyRevenue: number | null;
  /** Change against the period before, when there is one. */
  revenueChangePct: number | null;
  decliningSkus: number;
  returnRatePct: number | null;
  /** Account health or ratings past the marketplace limits (attention) or close to them (watch). */
  healthAlerts: { level: "attention" | "watch"; text: string }[];
};

export type BrandSnapshot = {
  id: string;
  name: string;
  category: string;
  audit: Section<AuditPart>;
  leakage: Section<LeakagePart>;
  stock: Section<StockPart>;
  ads: Section<AdsPart>;
  pricing: Section<PricingPart>;
  /** Optional so older snapshots (and tests) without it still work. */
  performance?: Section<PerformancePart>;
};

export type Level = "attention" | "watch" | "good" | "no_data";

export const LEVEL_LABELS: Record<Level, string> = {
  attention: "Needs attention",
  watch: "Keep an eye",
  good: "Healthy",
  no_data: "No data yet",
};

export type Area = "audit" | "leakage" | "stock" | "ads" | "pricing" | "performance";

export type Finding = { level: "attention" | "watch"; area: Area; text: string; href: string };

export type BrandRating = { level: Level; findings: Finding[]; sectionsWithData: number };

/** Audit scores under this need attention; under GOOD_SCORE are worth watching. */
export const POOR_SCORE = 50;
export const GOOD_SCORE = 75;
/** Leakage at or above this share of marketplace sales needs attention. */
export const LEAKAGE_ATTENTION_SHARE = 0.1;
/** Wasted ad spend at or above this share of spend needs attention. */
export const AD_WASTE_ATTENTION_PCT = 20;
/** A fall in marketplace sales (%) against the period before that needs attention, or is worth watching. */
export const SALES_DROP_ATTENTION_PCT = 20;
export const SALES_DROP_WATCH_PCT = 10;
/** A return rate (%) worth watching. */
export const RETURN_RATE_WATCH_PCT = 8;

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

export function auditHref(b: Pick<BrandSnapshot, "audit">) {
  return b.audit.state === "ok" ? `/audits/${b.audit.data.id}` : "/audits";
}

export function agentHref(area: Area, b: Pick<BrandSnapshot, "id" | "audit" | "pricing">) {
  switch (area) {
    case "audit":
      return auditHref(b);
    case "leakage":
      return `/audits/marketplace/${b.id}`;
    case "stock":
      return `/inventory/${b.id}`;
    case "ads":
      return `/ads/${b.id}`;
    case "pricing":
      return b.pricing.state === "ok" ? `/pricing/${b.pricing.data.runId}` : "/pricing";
    case "performance":
      return `/performance/${b.id}`;
  }
}

/** What needs doing for one brand, most urgent first, worked out from the agents' own figures. */
export function rateBrand(b: BrandSnapshot): BrandRating {
  const findings: Finding[] = [];
  const add = (level: Finding["level"], area: Area, text: string) => findings.push({ level, area, text, href: agentHref(area, b) });

  if (b.audit.state === "ok" && b.audit.data.score !== null) {
    const s = b.audit.data.score;
    if (s < POOR_SCORE) add("attention", "audit", `Brand health score is ${s}/100`);
    else if (s < GOOD_SCORE) add("watch", "audit", `Brand health score is ${s}/100`);
  }

  if (b.leakage.state === "ok" && b.leakage.data.monthlyLoss > 0) {
    const l = b.leakage.data;
    const share = l.monthlyRevenue ? l.monthlyLoss / l.monthlyRevenue : null;
    const what = l.topKind ? ` (mostly ${l.topKind.label.toLowerCase()})` : "";
    add(share !== null && share >= LEAKAGE_ATTENTION_SHARE ? "attention" : "watch", "leakage", `Losing about ${rupees(l.monthlyLoss)} a month in marketplace sales${what}`);
  }

  if (b.stock.state === "ok") {
    const s = b.stock.data;
    const urgent = s.outOfStock + s.runningOut;
    if (urgent > 0) add("attention", "stock", `${plural(urgent, "SKU")} out of stock or about to run out`);
    else if (s.reorder > 0) add("watch", "stock", `${plural(s.reorder, "SKU")} to reorder now`);
    else if (s.highAlerts > 0) add("attention", "stock", `${plural(s.highAlerts, "urgent stock alert")}`);
  }

  if (b.ads.state === "ok" && b.ads.data.spend > 0) {
    const a = b.ads.data;
    if (a.wastedSpend > 0 && (a.wastedSharePct ?? 0) >= AD_WASTE_ATTENTION_PCT) add("attention", "ads", `${rupees(a.wastedSpend)} of ad spend brought no sales (${a.wastedSharePct}%)`);
    else if (a.acosPct === null) add("attention", "ads", `${rupees(a.spend)} of ad spend with no ad sales`);
    else if (a.acosPct > a.targetAcosPct) add("watch", "ads", `ACoS is ${a.acosPct}%, above the ${a.targetAcosPct}% target`);
    else if (a.wastedSpend > 0) add("watch", "ads", `${rupees(a.wastedSpend)} of ad spend brought no sales`);
  }

  if (b.pricing.state === "ok") {
    const p = b.pricing.data;
    if (p.lossMaking > 0) add("attention", "pricing", `${plural(p.lossMaking, "SKU")} sold at a loss`);
    else if (p.belowTarget > 0) add("watch", "pricing", `${plural(p.belowTarget, "SKU")} below the ${p.targetMarginPct}% margin target`);
  }

  if (b.performance?.state === "ok") {
    const p = b.performance.data;
    for (const h of p.healthAlerts) add(h.level, "performance", h.text);
    if (p.revenueChangePct !== null && p.revenueChangePct <= -SALES_DROP_ATTENTION_PCT) add("attention", "performance", `Marketplace sales down ${Math.abs(p.revenueChangePct)}% on the period before`);
    else if (p.revenueChangePct !== null && p.revenueChangePct <= -SALES_DROP_WATCH_PCT) add("watch", "performance", `Marketplace sales down ${Math.abs(p.revenueChangePct)}% on the period before`);
    else if (p.decliningSkus > 0 && p.revenueChangePct !== null && p.revenueChangePct < 0) add("watch", "performance", `${plural(p.decliningSkus, "SKU")} selling less than before`);
    if (p.returnRatePct !== null && p.returnRatePct >= RETURN_RATE_WATCH_PCT) add("watch", "performance", `${p.returnRatePct}% of units shipped come back as returns`);
  }

  findings.sort((x, y) => (x.level === y.level ? 0 : x.level === "attention" ? -1 : 1));
  const sectionsWithData = [b.audit, b.leakage, b.stock, b.ads, b.pricing, b.performance].filter((s) => s?.state === "ok").length;
  const level: Level = findings.some((f) => f.level === "attention") ? "attention" : findings.length ? "watch" : sectionsWithData ? "good" : "no_data";
  return { level, findings, sectionsWithData };
}

export type OverviewTotals = {
  brands: number;
  needsAttention: number;
  monthlyLeakage: number;
  leakageBrands: number;
  urgentStockSkus: number;
  stockBrands: number;
  adSpend: number;
  wastedAdSpend: number;
  adsBrands: number;
  lossMakingSkus: number;
  belowTargetSkus: number;
  pricingBrands: number;
  averageAuditScore: number | null;
  auditedBrands: number;
  /** Marketplace sales per 30 days across brands with sales reports, and the change for brands with an earlier period. */
  marketplaceRevenue: number;
  marketplaceRevenueChangePct: number | null;
  performanceBrands: number;
};

/** Workspace-wide headline figures, adding up only brands that have data for each agent. */
export function overviewTotals(brands: BrandSnapshot[], ratings: BrandRating[]): OverviewTotals {
  const ok = <T,>(s: Section<T>): T | null => (s.state === "ok" ? s.data : null);
  const audits = brands.map((b) => ok(b.audit)).filter((a): a is AuditPart => !!a && a.score !== null);
  const leak = brands.map((b) => ok(b.leakage)).filter((x): x is LeakagePart => !!x);
  const stock = brands.map((b) => ok(b.stock)).filter((x): x is StockPart => !!x);
  const ads = brands.map((b) => ok(b.ads)).filter((x): x is AdsPart => !!x);
  const pricing = brands.map((b) => ok(b.pricing)).filter((x): x is PricingPart => !!x);
  const perf = brands.map((b) => (b.performance ? ok(b.performance) : null)).filter((x): x is PerformancePart => !!x && x.monthlyRevenue !== null);
  const comparable = perf.filter((p) => p.revenueChangePct !== null && p.revenueChangePct > -100);
  const nowSales = comparable.reduce((s, p) => s + (p.monthlyRevenue as number), 0);
  const beforeSales = comparable.reduce((s, p) => s + (p.monthlyRevenue as number) / (1 + (p.revenueChangePct as number) / 100), 0);
  const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((s, x) => s + f(x), 0);
  return {
    brands: brands.length,
    needsAttention: ratings.filter((r) => r.level === "attention").length,
    monthlyLeakage: Math.round(sum(leak, (l) => l.monthlyLoss)),
    leakageBrands: leak.length,
    urgentStockSkus: sum(stock, (s) => s.outOfStock + s.runningOut),
    stockBrands: stock.length,
    adSpend: Math.round(sum(ads, (a) => a.spend)),
    wastedAdSpend: Math.round(sum(ads, (a) => a.wastedSpend)),
    adsBrands: ads.length,
    lossMakingSkus: sum(pricing, (p) => p.lossMaking),
    belowTargetSkus: sum(pricing, (p) => p.belowTarget),
    pricingBrands: pricing.length,
    averageAuditScore: audits.length ? Math.round(sum(audits, (a) => a.score as number) / audits.length) : null,
    auditedBrands: audits.length,
    marketplaceRevenue: Math.round(sum(perf, (p) => p.monthlyRevenue as number)),
    marketplaceRevenueChangePct: beforeSales > 0 ? Math.round(((nowSales - beforeSales) / beforeSales) * 1000) / 10 : null,
    performanceBrands: perf.length,
  };
}

/** Brands that need attention first, then ones to watch, then the rest by name. */
export function sortByUrgency<T extends { name: string; rating: BrandRating }>(rows: T[]): T[] {
  const order: Record<Level, number> = { attention: 0, watch: 1, good: 2, no_data: 3 };
  return [...rows].sort((a, b) => order[a.rating.level] - order[b.rating.level] || b.rating.findings.length - a.rating.findings.length || a.name.localeCompare(b.name));
}
