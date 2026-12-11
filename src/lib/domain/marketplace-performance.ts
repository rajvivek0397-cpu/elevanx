// Marketplace Performance agent: how a brand sells on Amazon and Flipkart
// over time, from the seller reports uploaded under Brand audits ->
// Marketplace reports, plus account health checks typed in by the team.
// - Sales trend: last 30 days against the 30 days before, from order-level
//   files (day by day), or else from the two latest sales reports.
// - Traffic: sessions, conversion (units / sessions) and buy box share, from
//   the two latest reports that have sessions (Amazon Business Report).
// - Quality: cancellation and return rates, from order-level files.
// - Account health and ratings against the marketplaces' published limits.
// Pure plain code: no database or Claude calls, so it can be tested alone.

import { MARKETPLACES, MARKETPLACE_LABELS, periodDays, type Marketplace } from "./marketplace-report";

export type PerfUpload = {
  id: string;
  marketplace: Marketplace;
  file_name: string;
  period_start: string;
  period_end: string;
  daily_rows: number;
};

export type PerfSalesLine = {
  upload_id: string;
  sku: string;
  title: string | null;
  units: number;
  revenue: number | null;
  sessions: number | null;
  buy_box_pct: number | null;
};

export type PerfDailyLine = {
  marketplace: Marketplace;
  sku: string;
  day: string;
  units: number;
  revenue: number | null;
  cancelled_units: number;
  returned_units: number;
};

export type HealthCheck = {
  id: string;
  marketplace: Marketplace;
  checked_on: string;
  seller_rating: number | null;
  product_rating: number | null;
  ratings_count: number | null;
  order_defect_pct: number | null;
  cancellation_pct: number | null;
  late_dispatch_pct: number | null;
  account_health_score: number | null;
  note: string | null;
};

// ---------------------------------------------------------------------------
// Thresholds
// ---------------------------------------------------------------------------

/** Days in each comparison window. */
export const WINDOW_DAYS = 30;
/** A window needs this many days of data before it is compared. */
export const MIN_WINDOW_DAYS = 14;
/** Sales change (%) that counts as growing or declining. */
export const TREND_PCT = 15;
/** Relative fall in conversion (%) that is flagged, with at least MIN_SESSIONS sessions. */
export const CONVERSION_DROP_PCT = 20;
export const MIN_SESSIONS = 100;
/** Buy box share under this (%) is flagged, and so is a fall of BUY_BOX_DROP_PTS points. */
export const LOW_BUY_BOX_PCT = 80;
export const BUY_BOX_DROP_PTS = 10;
/** Return and cancellation rates (%) that are flagged, with at least MIN_PROBLEM_UNITS units. */
export const HIGH_RETURN_PCT = 8;
export const HIGH_CANCEL_PCT = 3;
export const MIN_PROBLEM_UNITS = 3;
/** Weeks in the trend chart. */
export const TREND_WEEKS = 12;

/** Account health limits. Amazon publishes these; Flipkart's Seller Hub uses similar ones. */
export const HEALTH_LIMITS = {
  order_defect_pct: { max: 1, label: "Order defect rate", unit: "%" },
  cancellation_pct: { max: 2.5, label: "Cancellation rate", unit: "%" },
  late_dispatch_pct: { max: 4, label: "Late dispatch rate", unit: "%" },
} as const;
/** Amazon Account Health Rating: 200+ is healthy, 100-199 at risk, under 100 critical. */
export const AHR_HEALTHY = 200;
export const AHR_CRITICAL = 100;
/** Ratings (out of 5) under WATCH are worth watching, under POOR need attention. */
export const RATING_WATCH = 4;
export const RATING_POOR = 3.5;

// ---------------------------------------------------------------------------
// Output types
// ---------------------------------------------------------------------------

export type Period = {
  from: string;
  to: string;
  /** Days with data inside the window. */
  days: number;
  revenue: number | null;
  units: number;
  /** Scaled to 30 days, so windows of different lengths compare fairly. */
  monthlyRevenue: number | null;
  monthlyUnits: number;
  cancelledUnits: number;
  returnedUnits: number;
  /** Cancelled ÷ all units ordered. null without order-level data. */
  cancelRatePct: number | null;
  /** Returned ÷ units shipped (sold + returned). */
  returnRatePct: number | null;
  /** Average selling price per unit. */
  avgPrice: number | null;
};

export type Traffic = {
  from: string;
  to: string;
  file: string;
  sessions: number;
  monthlySessions: number;
  units: number;
  conversionPct: number | null;
  buyBoxPct: number | null;
};

export type TrendPoint = { label: string; from: string; to: string; revenue: number; units: number; partial: boolean };

export type MarketplacePerformance = {
  marketplace: Marketplace;
  /** orders: day-by-day order files; reports: totals per report period. */
  source: "orders" | "reports" | null;
  current: Period | null;
  previous: Period | null;
  revenueChangePct: number | null;
  unitsChangePct: number | null;
  traffic: { current: Traffic | null; previous: Traffic | null };
  conversionChangePct: number | null;
  buyBoxChangePts: number | null;
  trend: TrendPoint[];
  trendBy: "week" | "report" | null;
};

export const SKU_TRENDS = ["growing", "steady", "declining", "stopped", "new", "no_history"] as const;
export type SkuTrend = (typeof SKU_TRENDS)[number];
export const SKU_TREND_LABELS: Record<SkuTrend, string> = {
  growing: "Growing",
  steady: "Steady",
  declining: "Declining",
  stopped: "Stopped selling",
  new: "New seller",
  no_history: "No earlier data",
};

export const SKU_FLAGS = ["conversion_drop", "buy_box_drop", "low_buy_box", "high_returns", "high_cancellations"] as const;
export type SkuFlag = (typeof SKU_FLAGS)[number];
export const SKU_FLAG_LABELS: Record<SkuFlag, string> = {
  conversion_drop: "Conversion falling",
  buy_box_drop: "Buy box falling",
  low_buy_box: "Low buy box",
  high_returns: "High returns",
  high_cancellations: "High cancellations",
};

export type SkuPerformance = {
  marketplace: Marketplace;
  sku: string;
  title: string | null;
  trend: SkuTrend;
  flags: SkuFlag[];
  monthlyRevenue: number | null;
  previousMonthlyRevenue: number | null;
  /** Rupees per 30 days gained (+) or lost (-) against the previous window. */
  revenueChange: number | null;
  revenueChangePct: number | null;
  monthlyUnits: number;
  previousMonthlyUnits: number | null;
  sessions: number | null;
  conversionPct: number | null;
  previousConversionPct: number | null;
  buyBoxPct: number | null;
  previousBuyBoxPct: number | null;
  cancelRatePct: number | null;
  returnRatePct: number | null;
  returnedUnits: number;
  cancelledUnits: number;
};

export type HealthAlert = { marketplace: Marketplace; metric: string; value: string; limit: string; level: "attention" | "watch" };

export type HealthView = {
  marketplace: Marketplace;
  latest: HealthCheck;
  previous: HealthCheck | null;
  alerts: HealthAlert[];
};

export type PerformanceAnalysis = {
  marketplaces: MarketplacePerformance[];
  totals: {
    monthlyRevenue: number | null;
    previousMonthlyRevenue: number | null;
    revenueChangePct: number | null;
    monthlyUnits: number;
    cancelRatePct: number | null;
    returnRatePct: number | null;
    /** The day the latest data reaches. */
    asOf: string | null;
  };
  skus: SkuPerformance[];
  health: HealthView[];
  counts: Record<SkuTrend | SkuFlag, number>;
  notes: string[];
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const round = (n: number, places = 0) => Math.round(n * 10 ** places) / 10 ** places;
const pct = (part: number, whole: number) => (whole > 0 ? round((part / whole) * 100, 1) : null);
const changePct = (now: number | null, before: number | null) => (now === null || before === null || before <= 0 ? null : round(((now - before) / before) * 100, 1));

export function addDays(day: string, n: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const shortDate = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

/** Days of [from, to] covered by at least one of the ranges. */
export function coveredDays(from: string, to: string, ranges: { start: string; end: string }[]) {
  let days = 0;
  for (let d = from; d <= to; d = addDays(d, 1)) if (ranges.some((r) => r.start <= d && d <= r.end)) days += 1;
  return days;
}

type Sums = { revenue: number; hasRevenue: boolean; units: number; cancelled: number; returned: number };
const emptySums = (): Sums => ({ revenue: 0, hasRevenue: false, units: 0, cancelled: 0, returned: 0 });
function addTo(s: Sums, l: { units: number; revenue: number | null; cancelled_units?: number; returned_units?: number }) {
  s.units += l.units;
  if (l.revenue !== null) {
    s.revenue += l.revenue;
    s.hasRevenue = true;
  }
  s.cancelled += l.cancelled_units ?? 0;
  s.returned += l.returned_units ?? 0;
}

function toPeriod(from: string, to: string, days: number, s: Sums, orderLevel: boolean): Period {
  const scale = WINDOW_DAYS / Math.max(days, 1);
  const revenue = s.hasRevenue ? round(s.revenue) : null;
  return {
    from,
    to,
    days,
    revenue,
    units: s.units,
    monthlyRevenue: revenue === null ? null : round(revenue * scale),
    monthlyUnits: round(s.units * scale),
    cancelledUnits: s.cancelled,
    returnedUnits: s.returned,
    cancelRatePct: orderLevel ? pct(s.cancelled, s.units + s.cancelled + s.returned) : null,
    returnRatePct: orderLevel ? pct(s.returned, s.units + s.returned) : null,
    avgPrice: revenue !== null && s.units > 0 ? round(revenue / s.units) : null,
  };
}

/** The latest report, and the latest one that ends before it starts (so the two never overlap). */
function lastTwo<T extends { period_start: string; period_end: string }>(uploads: T[]): [T | null, T | null] {
  const sorted = [...uploads].sort((a, b) => b.period_end.localeCompare(a.period_end) || periodDays(a.period_start, a.period_end) - periodDays(b.period_start, b.period_end));
  const current = sorted[0] ?? null;
  const previous = current ? (sorted.find((u) => u.period_end < current.period_start) ?? null) : null;
  return [current, previous];
}

type SkuAcc = {
  title: string | null;
  cur: Sums;
  prev: Sums | null;
  sessions: number | null;
  prevSessions: number | null;
  trafficUnits: number;
  prevTrafficUnits: number;
  buyBox: number | null;
  prevBuyBox: number | null;
};

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

export function analysePerformance(input: { uploads: PerfUpload[]; lines: PerfSalesLine[]; daily: PerfDailyLine[]; health: HealthCheck[] }): PerformanceAnalysis {
  const notes: string[] = [];
  const marketplaces: MarketplacePerformance[] = [];
  const skus: SkuPerformance[] = [];
  const linesByUpload = new Map<string, PerfSalesLine[]>();
  for (const l of input.lines) {
    const list = linesByUpload.get(l.upload_id) ?? [];
    list.push(l);
    linesByUpload.set(l.upload_id, list);
  }
  const titles = new Map<string, string>();
  for (const l of input.lines) if (l.title && !titles.has(l.sku)) titles.set(l.sku, l.title);

  for (const marketplace of MARKETPLACES) {
    const uploads = input.uploads.filter((u) => u.marketplace === marketplace);
    if (!uploads.length) continue;
    const label = MARKETPLACE_LABELS[marketplace];
    const accs = new Map<string, SkuAcc>();
    const acc = (sku: string) => {
      let a = accs.get(sku);
      if (!a) {
        a = { title: titles.get(sku) ?? null, cur: emptySums(), prev: null, sessions: null, prevSessions: null, trafficUnits: 0, prevTrafficUnits: 0, buyBox: null, prevBuyBox: null };
        accs.set(sku, a);
      }
      return a;
    };

    // --- Sales ------------------------------------------------------------
    const dailyUploads = uploads.filter((u) => u.daily_rows > 0);
    const daily = input.daily.filter((d) => d.marketplace === marketplace);
    let source: MarketplacePerformance["source"] = null;
    let current: Period | null = null;
    let previous: Period | null = null;
    let trend: TrendPoint[] = [];
    let trendBy: MarketplacePerformance["trendBy"] = null;
    let curScale = 1;
    let prevScale = 1;

    if (dailyUploads.length && daily.length) {
      source = "orders";
      const ranges = dailyUploads.map((u) => ({ start: u.period_start, end: u.period_end }));
      const asOf = dailyUploads.map((u) => u.period_end).sort().pop()!;
      const curFrom = addDays(asOf, -(WINDOW_DAYS - 1));
      const prevTo = addDays(curFrom, -1);
      const prevFrom = addDays(prevTo, -(WINDOW_DAYS - 1));
      const curDays = coveredDays(curFrom, asOf, ranges);
      const prevDays = coveredDays(prevFrom, prevTo, ranges);
      const cur = emptySums();
      const prev = emptySums();
      for (const d of daily) {
        if (d.day >= curFrom && d.day <= asOf) {
          addTo(cur, d);
          addTo(acc(d.sku).cur, d);
        } else if (d.day >= prevFrom && d.day <= prevTo && prevDays >= MIN_WINDOW_DAYS) {
          addTo(prev, d);
          const a = acc(d.sku);
          a.prev ??= emptySums();
          addTo(a.prev, d);
        }
      }
      current = toPeriod(curFrom, asOf, curDays, cur, true);
      curScale = WINDOW_DAYS / Math.max(curDays, 1);
      if (prevDays >= MIN_WINDOW_DAYS) {
        previous = toPeriod(prevFrom, prevTo, prevDays, prev, true);
        prevScale = WINDOW_DAYS / prevDays;
        // SKUs that sold before but not now still need a "previous" to show they stopped.
        for (const a of accs.values()) a.prev ??= emptySums();
      }
      if (curDays < MIN_WINDOW_DAYS) notes.push(`${label}: the order files cover only ${curDays} of the last ${WINDOW_DAYS} days, so the monthly figures are scaled up from a short period.`);
      if (!previous) notes.push(`${label}: upload an orders report for the ${WINDOW_DAYS} days before ${shortDate(curFrom)} to compare this month with last month.`);

      // Weekly trend, Monday to Sunday, for the last TREND_WEEKS weeks with data.
      const weeks = new Map<string, { revenue: number; units: number }>();
      for (const d of daily) {
        const w = mondayOf(d.day);
        const e = weeks.get(w) ?? { revenue: 0, units: 0 };
        e.units += d.units;
        e.revenue += d.revenue ?? 0;
        weeks.set(w, e);
      }
      trend = [...weeks.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-TREND_WEEKS)
        .map(([from, v]) => {
          const to = addDays(from, 6);
          return { label: shortDate(from), from, to, revenue: round(v.revenue), units: v.units, partial: coveredDays(from, to, ranges) < 7 };
        });
      trendBy = "week";
    } else {
      const [cu, pu] = lastTwo(uploads);
      if (cu) {
        source = "reports";
        const sumOf = (u: PerfUpload, into: "cur" | "prev") => {
          const s = emptySums();
          for (const l of linesByUpload.get(u.id) ?? []) {
            addTo(s, l);
            const a = acc(l.sku);
            if (into === "cur") addTo(a.cur, l);
            else addTo((a.prev ??= emptySums()), l);
          }
          return s;
        };
        const cDays = periodDays(cu.period_start, cu.period_end);
        current = toPeriod(cu.period_start, cu.period_end, cDays, sumOf(cu, "cur"), false);
        curScale = WINDOW_DAYS / cDays;
        if (pu) {
          const pDays = periodDays(pu.period_start, pu.period_end);
          previous = toPeriod(pu.period_start, pu.period_end, pDays, sumOf(pu, "prev"), false);
          prevScale = WINDOW_DAYS / pDays;
          for (const a of accs.values()) a.prev ??= emptySums();
        } else {
          notes.push(`${label}: only one sales report so far. Upload the report for the period before ${shortDate(cu.period_start)} to see the trend.`);
        }
        trend = [...uploads]
          .sort((a, b) => a.period_end.localeCompare(b.period_end))
          .filter((u, i, all) => !all.slice(i + 1).some((v) => v.period_start <= u.period_end && v.period_end >= u.period_start && v.period_end > u.period_end))
          .slice(-TREND_WEEKS)
          .map((u) => {
            const s = emptySums();
            for (const l of linesByUpload.get(u.id) ?? []) addTo(s, l);
            return { label: `${shortDate(u.period_start)}–${shortDate(u.period_end)}`, from: u.period_start, to: u.period_end, revenue: round(s.revenue), units: s.units, partial: false };
          });
        trendBy = "report";
        notes.push(`${label}: for weekly trends, cancellations and returns, upload an orders report that has order dates and order status.`);
      }
    }

    // --- Traffic (sessions, conversion, buy box) --------------------------
    const withSessions = uploads.filter((u) => (linesByUpload.get(u.id) ?? []).some((l) => l.sessions !== null));
    const [tc, tp] = lastTwo(withSessions);
    const traffic = (u: PerfUpload | null, into: "cur" | "prev"): Traffic | null => {
      if (!u) return null;
      let sessions = 0;
      let units = 0;
      let bbSum = 0;
      let bbWeight = 0;
      for (const l of linesByUpload.get(u.id) ?? []) {
        if (l.sessions === null) continue;
        sessions += l.sessions;
        units += l.units;
        const a = acc(l.sku);
        if (into === "cur") {
          a.sessions = (a.sessions ?? 0) + l.sessions;
          a.trafficUnits += l.units;
          if (l.buy_box_pct !== null) a.buyBox = l.buy_box_pct;
        } else {
          a.prevSessions = (a.prevSessions ?? 0) + l.sessions;
          a.prevTrafficUnits += l.units;
          if (l.buy_box_pct !== null) a.prevBuyBox = l.buy_box_pct;
        }
        if (l.buy_box_pct !== null) {
          const w = Math.max(l.sessions, 1);
          bbSum += l.buy_box_pct * w;
          bbWeight += w;
        }
      }
      const days = periodDays(u.period_start, u.period_end);
      return {
        from: u.period_start,
        to: u.period_end,
        file: u.file_name,
        sessions,
        monthlySessions: round((sessions * WINDOW_DAYS) / days),
        units,
        conversionPct: pct(units, sessions),
        buyBoxPct: bbWeight ? round(bbSum / bbWeight, 1) : null,
      };
    };
    const tCur = traffic(tc, "cur");
    const tPrev = traffic(tp, "prev");
    if (!tCur && marketplace === "amazon") notes.push("Amazon: upload the Business Report (Detail Page Sales and Traffic by Child Item) to track sessions, conversion and buy box.");
    else if (tCur && !tPrev) notes.push(`${label}: upload the traffic report for the period before ${shortDate(tCur.from)} too, to see whether sessions and conversion are rising or falling.`);

    marketplaces.push({
      marketplace,
      source,
      current,
      previous,
      revenueChangePct: changePct(current?.monthlyRevenue ?? null, previous?.monthlyRevenue ?? null),
      unitsChangePct: changePct(current?.monthlyUnits ?? null, previous?.monthlyUnits ?? null),
      traffic: { current: tCur, previous: tPrev },
      conversionChangePct: changePct(tCur?.conversionPct ?? null, tPrev?.conversionPct ?? null),
      buyBoxChangePts: tCur?.buyBoxPct != null && tPrev?.buyBoxPct != null ? round(tCur.buyBoxPct - tPrev.buyBoxPct, 1) : null,
      trend,
      trendBy,
    });

    // --- SKUs ---------------------------------------------------------------
    for (const [sku, a] of accs) {
      // A SKU with no sales now sold ₹0, when the files have rupee amounts at all.
      const monthlyRevenue = a.cur.hasRevenue ? round(a.cur.revenue * curScale) : a.cur.units === 0 && current?.revenue != null ? 0 : null;
      const previousMonthlyRevenue = a.prev ? (a.prev.hasRevenue ? round(a.prev.revenue * prevScale) : a.prev.units === 0 ? 0 : null) : null;
      const monthlyUnits = round(a.cur.units * curScale);
      const previousMonthlyUnits = a.prev ? round(a.prev.units * prevScale) : null;
      const now = monthlyRevenue ?? monthlyUnits;
      const before = monthlyRevenue !== null ? previousMonthlyRevenue : previousMonthlyUnits;
      let trendLabel: SkuTrend;
      if (before === null) trendLabel = "no_history";
      else if (before === 0) trendLabel = now > 0 ? "new" : "steady";
      else if (a.cur.units === 0) trendLabel = "stopped";
      else {
        const c = ((now - before) / before) * 100;
        trendLabel = c >= TREND_PCT ? "growing" : c <= -TREND_PCT ? "declining" : "steady";
      }
      const conversionPct = a.sessions ? pct(a.trafficUnits, a.sessions) : null;
      const previousConversionPct = a.prevSessions ? pct(a.prevTrafficUnits, a.prevSessions) : null;
      const cancelRatePct = source === "orders" ? pct(a.cur.cancelled, a.cur.units + a.cur.cancelled + a.cur.returned) : null;
      const returnRatePct = source === "orders" ? pct(a.cur.returned, a.cur.units + a.cur.returned) : null;
      const flags: SkuFlag[] = [];
      if (conversionPct !== null && previousConversionPct && (a.sessions ?? 0) >= MIN_SESSIONS && ((previousConversionPct - conversionPct) / previousConversionPct) * 100 >= CONVERSION_DROP_PCT) flags.push("conversion_drop");
      if (a.buyBox !== null && a.prevBuyBox !== null && a.prevBuyBox - a.buyBox >= BUY_BOX_DROP_PTS) flags.push("buy_box_drop");
      else if (a.buyBox !== null && a.buyBox < LOW_BUY_BOX_PCT) flags.push("low_buy_box");
      if (returnRatePct !== null && returnRatePct >= HIGH_RETURN_PCT && a.cur.returned >= MIN_PROBLEM_UNITS) flags.push("high_returns");
      if (cancelRatePct !== null && cancelRatePct >= HIGH_CANCEL_PCT && a.cur.cancelled >= MIN_PROBLEM_UNITS) flags.push("high_cancellations");
      // Nothing sold in either window and nothing to flag: not worth a row.
      if (a.cur.units === 0 && !(a.prev && a.prev.units > 0) && !flags.length && !a.sessions) continue;
      skus.push({
        marketplace,
        sku,
        title: a.title,
        trend: trendLabel,
        flags,
        monthlyRevenue,
        previousMonthlyRevenue,
        revenueChange: monthlyRevenue !== null && previousMonthlyRevenue !== null ? round(monthlyRevenue - previousMonthlyRevenue) : null,
        revenueChangePct: changePct(monthlyRevenue, previousMonthlyRevenue),
        monthlyUnits,
        previousMonthlyUnits,
        sessions: a.sessions,
        conversionPct,
        previousConversionPct,
        buyBoxPct: a.buyBox,
        previousBuyBoxPct: a.prevBuyBox,
        cancelRatePct,
        returnRatePct,
        returnedUnits: a.cur.returned,
        cancelledUnits: a.cur.cancelled,
      });
    }
  }

  // Biggest rupee movements first (losses and gains alike), then by sales.
  skus.sort((x, y) => Math.abs(y.revenueChange ?? 0) - Math.abs(x.revenueChange ?? 0) || (y.monthlyRevenue ?? 0) - (x.monthlyRevenue ?? 0) || x.sku.localeCompare(y.sku));

  // --- Account health ---------------------------------------------------
  const health: HealthView[] = [];
  for (const marketplace of MARKETPLACES) {
    const checks = input.health.filter((h) => h.marketplace === marketplace).sort((a, b) => b.checked_on.localeCompare(a.checked_on));
    if (!checks.length) continue;
    health.push({ marketplace, latest: checks[0], previous: checks[1] ?? null, alerts: healthAlerts(checks[0]) });
  }
  if (!health.length) notes.push("Add an account health check (ratings, order defect, cancellation and late dispatch rates from Seller Central or Seller Hub) to track account health over time.");

  // --- Totals --------------------------------------------------------------
  const withSales = marketplaces.filter((m) => m.current);
  const sum = (xs: (number | null | undefined)[]) => (xs.some((x) => x !== null && x !== undefined) ? round(xs.reduce<number>((s, x) => s + (x ?? 0), 0)) : null);
  const comparable = withSales.filter((m) => m.previous && m.current?.monthlyRevenue !== null && m.previous.monthlyRevenue !== null);
  const orderLevel = withSales.filter((m) => m.source === "orders" && m.current);
  const ord = orderLevel.reduce((s, m) => ({ units: s.units + m.current!.units, cancelled: s.cancelled + m.current!.cancelledUnits, returned: s.returned + m.current!.returnedUnits }), { units: 0, cancelled: 0, returned: 0 });
  const curRevenue = sum(comparable.map((m) => m.current!.monthlyRevenue));
  const prevRevenue = sum(comparable.map((m) => m.previous!.monthlyRevenue));
  const counts = Object.fromEntries([...SKU_TRENDS, ...SKU_FLAGS].map((k) => [k, 0])) as Record<SkuTrend | SkuFlag, number>;
  for (const s of skus) {
    counts[s.trend] += 1;
    for (const f of s.flags) counts[f] += 1;
  }

  return {
    marketplaces,
    totals: {
      monthlyRevenue: sum(withSales.map((m) => m.current!.monthlyRevenue)),
      previousMonthlyRevenue: comparable.length ? prevRevenue : null,
      revenueChangePct: changePct(curRevenue, prevRevenue),
      monthlyUnits: round(withSales.reduce((s, m) => s + m.current!.monthlyUnits, 0)),
      cancelRatePct: orderLevel.length ? pct(ord.cancelled, ord.units + ord.cancelled + ord.returned) : null,
      returnRatePct: orderLevel.length ? pct(ord.returned, ord.units + ord.returned) : null,
      asOf: withSales.map((m) => m.current!.to).sort().pop() ?? null,
    },
    skus,
    health,
    counts,
    notes,
  };
}

/** What in one health check is past the marketplace's limits. */
export function healthAlerts(h: HealthCheck): HealthAlert[] {
  const out: HealthAlert[] = [];
  for (const key of Object.keys(HEALTH_LIMITS) as (keyof typeof HEALTH_LIMITS)[]) {
    const v = h[key];
    const lim = HEALTH_LIMITS[key];
    if (v === null || v === undefined) continue;
    if (v > lim.max) out.push({ marketplace: h.marketplace, metric: lim.label, value: `${v}%`, limit: `under ${lim.max}%`, level: "attention" });
    else if (v > lim.max * 0.75) out.push({ marketplace: h.marketplace, metric: lim.label, value: `${v}%`, limit: `under ${lim.max}%`, level: "watch" });
  }
  if (h.account_health_score !== null) {
    // Under 200 Amazon calls the account "at risk", under 100 "critical": both can lead to deactivation.
    if (h.account_health_score < AHR_HEALTHY)
      out.push({ marketplace: h.marketplace, metric: "Account Health Rating", value: `${h.account_health_score}${h.account_health_score < AHR_CRITICAL ? " (critical)" : " (at risk)"}`, limit: `${AHR_HEALTHY} or more`, level: "attention" });
  }
  for (const [key, label] of [
    ["seller_rating", "Seller rating"],
    ["product_rating", "Average product rating"],
  ] as const) {
    const v = h[key];
    if (v === null) continue;
    if (v < RATING_POOR) out.push({ marketplace: h.marketplace, metric: label, value: `${v} / 5`, limit: `${RATING_WATCH} or more`, level: "attention" });
    else if (v < RATING_WATCH) out.push({ marketplace: h.marketplace, metric: label, value: `${v} / 5`, limit: `${RATING_WATCH} or more`, level: "watch" });
  }
  return out;
}
