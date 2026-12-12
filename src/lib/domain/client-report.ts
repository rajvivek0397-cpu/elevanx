// The branded client report: one document per brand that pulls together the
// latest saved findings of every agent. Plain functions over data the agents
// already worked out, so nothing here calls Claude or recalculates a number.

import type { AuditReport } from "@/lib/validation/audit-report";
import { AUDIT_AREA_LABELS } from "@/lib/validation/audit-report";
import { WEBSITE_CATEGORY_LABELS, type WebsiteAuditReport } from "@/lib/validation/website-audit";
import type { LaunchReport } from "@/lib/validation/launch-readiness";
import { LAUNCH_AREA_LABELS } from "@/lib/validation/launch-readiness";
import type { LeakageKind, MarketplaceLeakage } from "@/lib/validation/marketplace-leakage";
import type { CatalogueSummary } from "@/lib/domain/product-intelligence";
import type { CatalogueInsights } from "@/lib/ai/product-intelligence";
import type { PricingSummary, SkuPricing } from "@/lib/domain/pricing";
import type { PositioningReport } from "@/lib/ai/pricing";
import type { InventoryAlert, InventorySummary } from "@/lib/domain/inventory";
import type { InventoryReport } from "@/lib/ai/inventory";
import type { AdsAnalysis } from "@/lib/domain/ads";
import type { AdsReport } from "@/lib/ai/ads";
import type { HealthAlert, PerformanceAnalysis, SkuPerformance } from "@/lib/domain/marketplace-performance";
import type { PerformanceReport } from "@/lib/ai/marketplace-performance";
import type { MarketResearchReport, WebSource } from "@/lib/ai/market-research";

export const REPORT_SECTIONS = ["audit", "launch", "performance", "leakage", "catalogue", "pricing", "inventory", "ads", "research"] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];

export const SECTION_LABELS: Record<ReportSection, string> = {
  audit: "Brand health audit",
  launch: "Launch readiness",
  performance: "Marketplace performance",
  leakage: "Marketplace sales leakage",
  catalogue: "Catalogue and listings",
  pricing: "Pricing and margins",
  inventory: "Inventory and stock",
  ads: "Ads and performance",
  research: "Market research",
};

/** Where in the app each section's data comes from, for the "not in this report" note. */
export const SECTION_HOW_TO_ADD: Record<ReportSection, string> = {
  audit: "Run a Basic or Advanced brand audit for the brand's website.",
  launch: "Run a Launch readiness audit (for brands not selling online yet).",
  performance: "Upload the brand's Amazon or Flipkart sales or orders reports under Brand audits → Marketplace reports, month after month.",
  leakage: "Upload the brand's Amazon or Flipkart listings and sales reports under Brand audits.",
  catalogue: "Analyse the brand's SKU sheet in Product intelligence.",
  pricing: "Add unit costs or competitor prices in Pricing & market.",
  inventory: "Upload stock and sales files in Inventory & warehouse.",
  ads: "Upload an Amazon or Flipkart ad report in Ads & performance.",
  research: "Fill in the research brief and write the research in Market research.",
};

export type ClientReportData = {
  brand: { id: string; name: string; category: string; country: string; website_url: string | null };
  preparedBy: string;
  generatedAt: string;
  audit:
    | ({ id: string; completedAt: string; score: number | null } & (
        | { version: 1; report: AuditReport }
        | { version: 2; report: WebsiteAuditReport; problems: { title: string; recommendation: string | null }[] }
      ))
    | null;
  launch: { id: string; completedAt: string; score: number | null; report: LaunchReport } | null;
  performance: {
    totals: PerformanceAnalysis["totals"];
    marketplaces: {
      marketplace: "amazon" | "flipkart";
      monthlyRevenue: number | null;
      revenueChangePct: number | null;
      conversionPct: number | null;
      buyBoxPct: number | null;
      returnRatePct: number | null;
    }[];
    /** Biggest falls in sales, worst first. */
    decliners: SkuPerformance[];
    /** Biggest gains, best first. */
    growers: SkuPerformance[];
    healthAlerts: HealthAlert[];
    report: { content: PerformanceReport; updatedAt: string; stale: boolean } | null;
  } | null;
  leakage: MarketplaceLeakage | null;
  catalogue: {
    runId: string;
    fileName: string;
    createdAt: string;
    summary: CatalogueSummary;
    insights: CatalogueInsights | null;
    listings: { written: number; approved: number };
  } | null;
  pricing: {
    runId: string;
    createdAt: string;
    targetMarginPct: number;
    summary: PricingSummary;
    /** Marketplace listings that lose money at today's price, biggest loss first. */
    lossMakers: LossMaker[];
    report: { content: PositioningReport; updatedAt: string; stale: boolean } | null;
  } | null;
  inventory: {
    summary: InventorySummary;
    alerts: InventoryAlert[];
    stockAsOf: string | null;
    report: { content: InventoryReport; updatedAt: string; stale: boolean } | null;
  } | null;
  ads: {
    targetAcosPct: number;
    totals: AdsAnalysis["totals"];
    period: { from: string; to: string } | null;
    negatives: number;
    toScale: number;
    report: { content: AdsReport; updatedAt: string; stale: boolean } | null;
  } | null;
  research: {
    report: MarketResearchReport;
    sources: WebSource[];
    webResearch: boolean;
    updatedAt: string;
    stale: boolean;
    /** Competitors and search terms in the uploaded files and ElevanX data. */
    competitorsInData: number;
    searchTerms: number;
  } | null;
  /** Sections that exist but could not be loaded (e.g. a database update not run yet). */
  unavailable: ReportSection[];
};

export type LossMaker = { sku: string; name: string; marketplace: "amazon" | "flipkart"; profit: number; marginPct: number; breakEven: number | null };

/** Listings that lose money at their current price, worst first. */
export function lossMakers(rows: SkuPricing[], limit = 10): LossMaker[] {
  return rows
    .flatMap((r) =>
      (["amazon", "flipkart"] as const).flatMap((m) => {
        const c = r.channels[m];
        return c.current && c.current.profit < 0 ? [{ sku: r.sku, name: r.name, marketplace: m, profit: c.current.profit, marginPct: c.current.marginPct, breakEven: c.recommendation.breakEven }] : [];
      }),
    )
    .sort((a, b) => a.profit - b.profit)
    .slice(0, limit);
}

/** The performance section from the agent's analysis, or null when it has nothing to show. */
export function performanceSection(analysis: PerformanceAnalysis, report: NonNullable<ClientReportData["performance"]>["report"]): ClientReportData["performance"] {
  if (analysis.totals.monthlyRevenue === null && !analysis.health.length) return null;
  return {
    totals: analysis.totals,
    marketplaces: analysis.marketplaces
      .filter((m) => m.current)
      .map((m) => ({
        marketplace: m.marketplace,
        monthlyRevenue: m.current!.monthlyRevenue,
        revenueChangePct: m.revenueChangePct,
        conversionPct: m.traffic.current?.conversionPct ?? null,
        buyBoxPct: m.traffic.current?.buyBoxPct ?? null,
        returnRatePct: m.current!.returnRatePct,
      })),
    decliners: analysis.skus.filter((s) => (s.revenueChange ?? 0) < 0).sort((a, b) => (a.revenueChange ?? 0) - (b.revenueChange ?? 0)).slice(0, 5),
    growers: analysis.skus.filter((s) => (s.revenueChange ?? 0) > 0).sort((a, b) => (b.revenueChange ?? 0) - (a.revenueChange ?? 0)).slice(0, 3),
    healthAlerts: analysis.health.flatMap((h) => h.alerts),
    report,
  };
}

/** The sections the report has data for, in reading order. */
export function includedSections(data: ClientReportData): ReportSection[] {
  return REPORT_SECTIONS.filter((s) => data[s] !== null);
}

/** Sections left out because there is no data yet. A launch audit is only suggested when there is no website audit. */
export function missingSections(data: ClientReportData): ReportSection[] {
  return REPORT_SECTIONS.filter((s) => data[s] === null && !(s === "launch" && data.audit) && !(s === "audit" && data.launch));
}

// ---------------------------------------------------------------------------
// Headline numbers
// ---------------------------------------------------------------------------

export type Kpi = { key: string; label: string; value: string; hint: string; tone: "good" | "warn" | "bad" | "neutral" };

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const scoreTone = (s: number | null): Kpi["tone"] => (s === null ? "neutral" : s >= 75 ? "good" : s >= 50 ? "warn" : "bad");

/** Up to five headline figures, only from sections that have data. */
export function headlineKpis(data: ClientReportData): Kpi[] {
  const kpis: Kpi[] = [];
  const health = data.audit ?? data.launch;
  if (health) {
    kpis.push({
      key: "score",
      label: data.audit ? "Brand health score" : "Launch readiness",
      value: health.score === null ? "–" : `${health.score}/100`,
      hint: data.audit ? "Website, content, images, pricing, marketplaces" : "Compliance, catalogue, content, margins, operations",
      tone: scoreTone(health.score),
    });
  }
  if (data.performance && data.performance.totals.monthlyRevenue !== null) {
    const { monthlyRevenue, revenueChangePct } = data.performance.totals;
    kpis.push({
      key: "sales",
      label: "Marketplace sales / 30 days",
      value: inr(monthlyRevenue),
      hint: revenueChangePct === null ? "Amazon and Flipkart, from the brand's own reports" : `${revenueChangePct > 0 ? "Up" : "Down"} ${Math.abs(revenueChangePct)}% on the period before`,
      tone: revenueChangePct === null ? "neutral" : revenueChangePct <= -10 ? "bad" : revenueChangePct < 0 ? "warn" : "good",
    });
  }
  if (data.leakage) {
    kpis.push({
      key: "leakage",
      label: "Sales leaking each month",
      value: inr(data.leakage.monthly_loss),
      hint: data.leakage.monthly_loss_estimated ? `${inr(data.leakage.monthly_loss_measured)} measured, the rest estimated` : "From the brand's own marketplace reports",
      tone: data.leakage.monthly_loss > 0 ? "bad" : "good",
    });
  }
  if (data.ads && data.ads.totals.spend > 0) {
    const { wastedSpend, wastedSharePct, acosPct } = data.ads.totals;
    kpis.push({
      key: "ads",
      label: "Ad spend wasted",
      value: inr(wastedSpend),
      hint: `${wastedSharePct === null ? "0" : wastedSharePct}% of ad spend · ACoS ${acosPct === null ? "–" : `${acosPct}%`}`,
      tone: wastedSpend > 0 ? (acosPct !== null && acosPct > data.ads.targetAcosPct ? "bad" : "warn") : "good",
    });
  }
  if (data.inventory) {
    const c = data.inventory.summary.statusCounts;
    const atRisk = c.out_of_stock + c.critical + c.reorder;
    kpis.push({
      key: "stock",
      label: "SKUs at stock risk",
      value: atRisk.toLocaleString("en-IN"),
      hint: `${c.out_of_stock} out of stock · ${c.critical} will run out · ${c.reorder} to reorder`,
      tone: c.out_of_stock + c.critical > 0 ? "bad" : atRisk > 0 ? "warn" : "good",
    });
  }
  if (data.pricing) {
    const { averageMarginPct, lossMaking } = data.pricing.summary;
    const margin = averageMarginPct.amazon ?? averageMarginPct.flipkart;
    if (margin !== null) {
      const loss = lossMaking.amazon + lossMaking.flipkart;
      kpis.push({
        key: "margin",
        label: `Average margin on ${averageMarginPct.amazon !== null ? "Amazon" : "Flipkart"}`,
        value: `${margin}%`,
        hint: `Target ${data.pricing.targetMarginPct}% · ${loss} loss-making SKU listing${loss === 1 ? "" : "s"}`,
        tone: margin < 0 ? "bad" : margin < data.pricing.targetMarginPct ? "warn" : "good",
      });
    }
  }
  if (kpis.length < 5 && data.catalogue) {
    kpis.push({
      key: "catalogue",
      label: "Catalogue readiness",
      value: `${data.catalogue.summary.averageReadiness}/100`,
      hint: `${data.catalogue.summary.readyToList} of ${data.catalogue.summary.skuCount} SKUs ready to list`,
      tone: scoreTone(data.catalogue.summary.averageReadiness),
    });
  }
  return kpis.slice(0, 5);
}

// ---------------------------------------------------------------------------
// Priorities: the best few actions from every agent, in one list
// ---------------------------------------------------------------------------

export type Priority = { title: string; detail: string; area: ReportSection; urgency: 0 | 1 | 2 };

const MARKETPLACE_NAME = { amazon: "Amazon", flipkart: "Flipkart" } as const;
const LEAKAGE_FIX: Record<LeakageKind, string> = {
  not_buyable: "Fix the suppressed listing",
  out_of_stock: "Restock the listing",
  lost_buy_box: "Win back the buy box",
  below_price_list: "Correct the price",
  above_mrp: "Bring the price under MRP",
  not_listed: "List the SKU",
};
const ALERT_FIX: Record<InventoryAlert["kind"], string> = {
  stock_out: "Reorder now",
  runs_out: "Stock will run out",
  reorder: "Reorder",
  send_to_marketplace: "Send stock to the marketplace",
  aged: "Clear aged stock",
  not_selling: "Not selling",
  overstock: "Overstocked",
  count_mismatch: "Recount stock",
  missing_stock: "Add to the stock sheet",
};

const LEVEL: Record<"high" | "medium" | "low", 0 | 1 | 2> = { high: 0, medium: 1, low: 2 };
const WHEN: Record<"today" | "this_week" | "this_month", 0 | 1 | 2> = { today: 0, this_week: 1, this_month: 2 };
const PRICING_ACTION: Record<PositioningReport["sku_actions"][number]["action"], string> = {
  raise_price: "Raise the price",
  lower_price: "Lower the price",
  keep_price: "Keep the price",
  cut_costs: "Cut costs",
  add_data: "Add data",
  review: "Review",
};
const INVENTORY_ACTION: Record<InventoryReport["actions"][number]["action"], string> = {
  reorder: "Reorder",
  send_to_fba: "Send stock to Amazon FBA",
  send_to_flipkart: "Send stock to Flipkart",
  clear_aged_stock: "Clear aged stock",
  pause_reorders: "Pause reorders",
  recount: "Recount stock",
  add_data: "Add data",
  review: "Review",
};
const PERFORMANCE_ACTION: Record<PerformanceReport["actions"][number]["action"], string> = {
  fix_listing: "Fix the listing",
  win_buy_box: "Win back the buy box",
  restock: "Restock",
  reduce_returns: "Cut returns",
  reduce_cancellations: "Cut cancellations",
  improve_ratings: "Improve ratings",
  fix_account_health: "Fix account health",
  push_winner: "Push a winner",
  investigate: "Look into",
  add_data: "Add data",
};
const ADS_ACTION: Record<AdsReport["actions"][number]["action"], string> = {
  add_negative: "Add as negative keyword",
  lower_bid: "Lower the bid",
  pause: "Pause",
  raise_bid: "Raise the bid",
  increase_budget: "Increase the budget",
  add_exact_keyword: "Add as exact keyword",
  fix_listing: "Fix the listing",
  add_data: "Add data",
  review: "Review",
};

/** Each section's own actions, best first. */
function sectionPriorities(data: ClientReportData): Priority[][] {
  const lists: Priority[][] = [];
  if (data.audit) {
    lists.push(
      data.audit.version === 2
        ? [...data.audit.report.top_actions]
            .sort((a, b) => LEVEL[a.impact] - LEVEL[b.impact])
            .map((a) => ({ title: a.title, detail: `${a.detail} (${WEBSITE_CATEGORY_LABELS[a.category]})`, area: "audit" as const, urgency: LEVEL[a.impact] }))
        : [...data.audit.report.top_actions]
            .sort((a, b) => LEVEL[a.impact] - LEVEL[b.impact])
            .map((a) => ({ title: a.title, detail: `${a.detail} (${AUDIT_AREA_LABELS[a.area]})`, area: "audit" as const, urgency: LEVEL[a.impact] })),
    );
  }
  if (data.launch) {
    const blockers = data.launch.report.blockers.map((b) => ({ title: b.title, detail: b.recommendation, area: "launch" as const, urgency: 0 as const }));
    const actions = [...data.launch.report.top_actions]
      .sort((a, b) => LEVEL[a.impact] - LEVEL[b.impact])
      .map((a) => ({ title: a.title, detail: `${a.detail} (${LAUNCH_AREA_LABELS[a.area]})`, area: "launch" as const, urgency: LEVEL[a.impact] }));
    lists.push([...blockers, ...actions]);
  }
  if (data.performance?.report) {
    lists.push(
      [...data.performance.report.content.actions]
        .sort((a, b) => WHEN[a.urgency] - WHEN[b.urgency])
        .map((a) => ({ title: `${PERFORMANCE_ACTION[a.action]}: ${a.target}`, detail: a.note, area: "performance" as const, urgency: WHEN[a.urgency] })),
    );
  } else if (data.performance) {
    const health = data.performance.healthAlerts
      .filter((a) => a.level === "attention")
      .map((a) => ({
        title: `Fix ${MARKETPLACE_NAME[a.marketplace]} ${a.metric.charAt(0).toLowerCase()}${a.metric.slice(1)}`,
        detail: `It is ${a.value}; it should be ${a.limit}. Accounts past these limits can be suspended.`,
        area: "performance" as const,
        urgency: 0 as const,
      }));
    const falls = data.performance.decliners
      .filter((s) => (s.revenueChange ?? 0) < 0)
      .map((s) => ({
        title: `Find out why ${s.sku} is selling less on ${MARKETPLACE_NAME[s.marketplace]}`,
        detail: `Sales fell by ${inr(-(s.revenueChange ?? 0))} a month${s.revenueChangePct !== null ? ` (${s.revenueChangePct}%)` : ""}. Check stock, the buy box, price and recent reviews.`,
        area: "performance" as const,
        urgency: 1 as const,
      }));
    lists.push([...health, ...falls]);
  }
  if (data.leakage && data.leakage.items.length) {
    lists.push(
      [...data.leakage.items]
        .filter((i) => i.monthly_loss !== null && i.monthly_loss > 0)
        .sort((a, b) => (b.monthly_loss ?? 0) - (a.monthly_loss ?? 0))
        .map((i) => ({
          title: `${LEAKAGE_FIX[i.kind]} on ${MARKETPLACE_NAME[i.marketplace]}: ${i.sku} (about ${inr(i.monthly_loss ?? 0)} a month${i.estimated ? ", estimate" : ""})`,
          detail: i.detail,
          area: "leakage" as const,
          urgency: (i.monthly_loss ?? 0) >= 10_000 ? 0 : 1,
        })),
    );
  }
  if (data.inventory) {
    const ai = data.inventory.report?.content.actions ?? [];
    lists.push(
      ai.length
        ? [...ai].sort((a, b) => WHEN[a.urgency] - WHEN[b.urgency]).map((a) => ({ title: `${INVENTORY_ACTION[a.action]}: ${a.sku}`, detail: a.note, area: "inventory" as const, urgency: WHEN[a.urgency] }))
        : data.inventory.alerts
            .filter((a, i, all) => a.severity !== "low" && all.findIndex((b) => b.sku === a.sku) === i)
            .map((a) => ({ title: `${ALERT_FIX[a.kind]}: ${a.sku}`, detail: a.message, area: "inventory" as const, urgency: LEVEL[a.severity] })),
    );
  }
  if (data.ads?.report) {
    lists.push(
      [...data.ads.report.content.actions]
        .sort((a, b) => WHEN[a.urgency] - WHEN[b.urgency])
        .map((a) => ({ title: `${ADS_ACTION[a.action]}: ${a.target}`, detail: a.note, area: "ads" as const, urgency: WHEN[a.urgency] })),
    );
  } else if (data.ads && data.ads.totals.wastedSpend > 0) {
    lists.push([
      {
        title: data.ads.negatives ? `Block ${data.ads.negatives} search term${data.ads.negatives === 1 ? "" : "s"} that never convert` : "Cut ad spend that brings no orders",
        detail: `${inr(data.ads.totals.wastedSpend)} (${data.ads.totals.wastedSharePct ?? 0}% of ad spend) went on clicks with no orders. ${data.ads.negatives ? "Add these terms as negative keywords in the same campaigns." : "Pause or cut bids on the campaigns with no sales."}`,
        area: "ads",
        urgency: (data.ads.totals.wastedSharePct ?? 0) >= 15 ? 0 : 1,
      },
    ]);
  }
  if (data.pricing?.report) {
    lists.push(
      data.pricing.report.content.sku_actions
        .filter((a) => a.action !== "keep_price")
        .map((a) => ({ title: `${PRICING_ACTION[a.action]}: ${a.sku}`, detail: a.note, area: "pricing" as const, urgency: a.action === "cut_costs" || a.action === "raise_price" ? 0 : 1 })),
    );
  } else if (data.pricing?.lossMakers.length) {
    lists.push(
      data.pricing.lossMakers.map((l) => ({
        title: `Stop selling at a loss on ${MARKETPLACE_NAME[l.marketplace]}: ${l.sku}`,
        detail: `Loses ${inr(-l.profit)} on every order after GST, fees and costs (margin ${l.marginPct.toFixed(1)}%).${l.breakEven ? ` The price needs to be at least ${inr(l.breakEven)} to break even, or costs need to come down.` : ""}`,
        area: "pricing" as const,
        urgency: 0 as const,
      })),
    );
  }
  if (data.catalogue?.insights) {
    lists.push(
      [...data.catalogue.insights.opportunities]
        .sort((a, b) => LEVEL[a.impact] - LEVEL[b.impact])
        .map((o) => ({ title: o.title, detail: o.detail, area: "catalogue" as const, urgency: LEVEL[o.impact] })),
    );
  } else if (data.catalogue) {
    lists.push(
      data.catalogue.summary.issues
        .filter((i) => i.severity !== "info" && i.count > 0)
        .sort((a, b) => (a.severity === b.severity ? b.count - a.count : a.severity === "critical" ? -1 : 1))
        .map((i) => ({ title: `${i.title} (${i.count} SKU${i.count === 1 ? "" : "s"})`, detail: i.fix, area: "catalogue" as const, urgency: i.severity === "critical" ? 0 : 2 })),
    );
  }
  if (data.research) {
    lists.push(
      data.research.report.opportunities
        .filter((o) => o.priority !== "low")
        .map((o) => ({ title: o.title, detail: o.note, area: "research" as const, urgency: o.priority === "high" ? (1 as const) : (2 as const) })),
    );
  }
  return lists.filter((l) => l.length);
}

/**
 * The most important actions across every agent. Takes each section's best
 * actions in turn so one agent can't fill the list, then sorts by urgency
 * (stable, so the turn order breaks ties).
 */
export function topPriorities(data: ClientReportData, limit = 8): Priority[] {
  const lists = sectionPriorities(data);
  const picked: Priority[] = [];
  for (let round = 0; picked.length < limit && lists.some((l) => l.length > round); round++) {
    for (const list of lists) {
      if (picked.length >= limit) break;
      if (list[round]) picked.push(list[round]);
    }
  }
  return picked.map((p, i) => ({ p, i })).sort((a, b) => a.p.urgency - b.p.urgency || a.i - b.i).map(({ p }) => p);
}

/** A one-paragraph opening for the report, built from the numbers only. */
export function openingSummary(data: ClientReportData): string {
  const parts: string[] = [];
  if (data.audit && data.audit.score !== null) parts.push(`${data.brand.name} scores ${data.audit.score}/100 on our brand health audit`);
  else if (data.launch && data.launch.score !== null) parts.push(`${data.brand.name} is ${data.launch.score}/100 ready to launch online`);
  if (data.performance?.totals.revenueChangePct != null && data.performance.totals.monthlyRevenue !== null) {
    const c = data.performance.totals.revenueChangePct;
    parts.push(`marketplace sales are ${c >= 0 ? "up" : "down"} ${Math.abs(c)}% to about ${inr(data.performance.totals.monthlyRevenue)} a month`);
  }
  if (data.leakage && data.leakage.monthly_loss > 0) parts.push(`about ${inr(data.leakage.monthly_loss)} of marketplace sales is leaking every month`);
  if (data.ads && data.ads.totals.wastedSpend > 0) parts.push(`${inr(data.ads.totals.wastedSpend)} of ad spend brought no orders`);
  if (data.inventory) {
    const c = data.inventory.summary.statusCounts;
    const risk = c.out_of_stock + c.critical;
    if (risk) parts.push(`${risk} SKU${risk === 1 ? " is" : "s are"} out of stock or about to run out`);
  }
  if (data.pricing) {
    const loss = data.pricing.summary.lossMaking.amazon + data.pricing.summary.lossMaking.flipkart;
    if (loss) parts.push(`${loss} marketplace listing${loss === 1 ? " sells" : "s sell"} at a loss`);
  }
  if (!parts.length) return `This report brings together what ElevanX found across ${data.brand.name}'s catalogue, marketplaces and operations, with the actions we recommend first.`;
  const joined = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0];
  return `${joined.charAt(0).toUpperCase()}${joined.slice(1)}. The priorities below are the fixes we would start with.`;
}
