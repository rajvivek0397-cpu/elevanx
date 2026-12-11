// Pricing & Market Intelligence: the rule-based half of the agent.
// Everything here is plain code (no AI): marketplace fees, profit and margin
// per SKU, competitor price statistics and the recommended selling price.
// It is pure so it runs the same on the server, in the browser and in tests.
// Claude only interprets these numbers afterwards.

// ---------------------------------------------------------------------------
// Fee tables
// ---------------------------------------------------------------------------

export const MARKETPLACES = ["amazon", "flipkart"] as const;
export type Marketplace = (typeof MARKETPLACES)[number];
export const MARKETPLACE_LABELS: Record<Marketplace, string> = { amazon: "Amazon.in", flipkart: "Flipkart" };

export const ZONES = ["local", "regional", "national"] as const;
export type Zone = (typeof ZONES)[number];
export const ZONE_LABELS: Record<Zone, string> = { local: "Local (same city)", regional: "Regional (same zone)", national: "National" };

/** A price slab: the fee applies when the selling price is at most `upTo` (null = any price above the previous slab). */
export type FeeSlab = { upTo: number | null; fee: number };
/** A commission rate for products whose category contains `keyword`. */
export type CategoryRate = { keyword: string; pct: number };

export type MarketplaceFees = {
  /** Commission is 0% when the selling price is at or below this (0 = never free). Above it, the rate applies to the whole price. */
  commissionFreeUpTo: number;
  defaultCommissionPct: number;
  categoryRates: CategoryRate[];
  /** Closing fee (Amazon) or fixed fee (Flipkart), per order, by selling price. */
  fixedFees: FeeSlab[];
  /** Collection / payment fee as % of the selling price (Flipkart). */
  collectionPct: number;
  /** Shipping (weight handling) fee per order: first 500 g, then each extra 500 g. */
  shipping: Record<Zone, { first500: number; extra500: number }>;
  /** True once someone has checked these rates against their own seller account. */
  checked: boolean;
  checkedOn: string | null;
};

export type PricingSettings = {
  version: 1;
  amazon: MarketplaceFees;
  flipkart: MarketplaceFees;
  /** GST charged by the marketplace on its fees. */
  feeGstPct: number;
  /** A GST-registered seller claims the GST on fees back as input credit, so it isn't a cost. */
  feeGstClaimable: boolean;
  /** Zone used for shipping estimates. National is the most expensive (safest) choice. */
  zone: Zone;
  /** Profit, as a share of the selling price, the recommended price must keep. */
  targetMarginPct: number;
  /** GST rate used when the sheet has none for a SKU. */
  fallbackGstPct: number;
  /** TCS and TDS the marketplace withholds from payouts. Both are claimable, so they reduce the payout, not profit. */
  tcsPct: number;
  tdsPct: number;
};

export const DEFAULT_RATES_NOTE =
  "Default rates are ElevanX estimates from public articles about the 2026 Amazon.in and Flipkart rate cards (checked December 2026). They are not official and change often: check them against your Seller Central / Seller Hub fee pages and edit them here.";

/**
 * Built-in starting rates. These are ASSUMPTIONS, not official figures: the
 * app labels them "assumed" until someone ticks "checked" on the fee page.
 */
export const DEFAULT_PRICING_SETTINGS: PricingSettings = {
  version: 1,
  amazon: {
    commissionFreeUpTo: 1000,
    defaultCommissionPct: 15,
    categoryRates: [],
    fixedFees: [
      { upTo: 300, fee: 21 },
      { upTo: 500, fee: 19 },
      { upTo: 1000, fee: 35 },
      { upTo: null, fee: 75 },
    ],
    collectionPct: 0,
    shipping: {
      local: { first500: 45, extra500: 15 },
      regional: { first500: 51, extra500: 17 },
      national: { first500: 72, extra500: 27 },
    },
    checked: false,
    checkedOn: null,
  },
  flipkart: {
    commissionFreeUpTo: 1000,
    defaultCommissionPct: 12,
    categoryRates: [],
    fixedFees: [
      { upTo: 500, fee: 12 },
      { upTo: 1000, fee: 15 },
      { upTo: null, fee: 25 },
    ],
    collectionPct: 2,
    shipping: {
      local: { first500: 40, extra500: 20 },
      regional: { first500: 55, extra500: 25 },
      national: { first500: 75, extra500: 35 },
    },
    checked: false,
    checkedOn: null,
  },
  feeGstPct: 18,
  feeGstClaimable: true,
  zone: "national",
  targetMarginPct: 20,
  fallbackGstPct: 18,
  tcsPct: 0.5,
  tdsPct: 0.1,
};

const num = (v: unknown, fallback: number, min = 0, max = 10_000_000) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

function normaliseFees(raw: unknown, base: MarketplaceFees): MarketplaceFees {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<MarketplaceFees>;
  const slabs = Array.isArray(r.fixedFees) && r.fixedFees.length ? r.fixedFees : base.fixedFees;
  const fixedFees = slabs
    .map((s) => ({ upTo: s?.upTo === null || s?.upTo === undefined ? null : num(s.upTo, 0), fee: num(s?.fee, 0) }))
    .sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  // The last slab always covers every higher price.
  if (fixedFees.length && fixedFees[fixedFees.length - 1].upTo !== null) fixedFees.push({ upTo: null, fee: fixedFees[fixedFees.length - 1].fee });
  const shipping = {} as MarketplaceFees["shipping"];
  for (const z of ZONES) {
    const s = (r.shipping as Partial<MarketplaceFees["shipping"]> | undefined)?.[z];
    shipping[z] = { first500: num(s?.first500, base.shipping[z].first500), extra500: num(s?.extra500, base.shipping[z].extra500) };
  }
  return {
    commissionFreeUpTo: num(r.commissionFreeUpTo, base.commissionFreeUpTo),
    defaultCommissionPct: num(r.defaultCommissionPct, base.defaultCommissionPct, 0, 100),
    categoryRates: (Array.isArray(r.categoryRates) ? r.categoryRates : base.categoryRates)
      .map((c) => ({ keyword: String(c?.keyword ?? "").trim().slice(0, 60), pct: num(c?.pct, 0, 0, 100) }))
      .filter((c) => c.keyword),
    fixedFees,
    collectionPct: num(r.collectionPct, base.collectionPct, 0, 100),
    shipping,
    checked: r.checked === true,
    checkedOn: r.checked === true && typeof r.checkedOn === "string" ? r.checkedOn.slice(0, 10) : null,
  };
}

/** Reads stored settings, filling anything missing or invalid with the defaults. */
export function normaliseSettings(raw: unknown): PricingSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<PricingSettings>;
  const d = DEFAULT_PRICING_SETTINGS;
  return {
    version: 1,
    amazon: normaliseFees(r.amazon, d.amazon),
    flipkart: normaliseFees(r.flipkart, d.flipkart),
    feeGstPct: num(r.feeGstPct, d.feeGstPct, 0, 100),
    feeGstClaimable: typeof r.feeGstClaimable === "boolean" ? r.feeGstClaimable : d.feeGstClaimable,
    zone: ZONES.includes(r.zone as Zone) ? (r.zone as Zone) : d.zone,
    targetMarginPct: num(r.targetMarginPct, d.targetMarginPct, 0, 90),
    fallbackGstPct: num(r.fallbackGstPct, d.fallbackGstPct, 0, 100),
    tcsPct: num(r.tcsPct, d.tcsPct, 0, 100),
    tdsPct: num(r.tdsPct, d.tdsPct, 0, 100),
  };
}

// ---------------------------------------------------------------------------
// Weight and size from the sheet
// ---------------------------------------------------------------------------

/** Weight in kg from text like "650 g", "1.2 kg", "500gm". Bare numbers: 50 or more are grams, less are kg. */
export function parseWeightKg(value: string | undefined | null): number | null {
  if (!value) return null;
  const m = String(value).toLowerCase().replace(/,/g, "").match(/(\d+(?:\.\d+)?)\s*(kgs?|kilo(?:gram)?s?|g|gms?|grams?|gr|lbs?|pounds?)?\b/);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2] ?? "";
  if (/^k/.test(unit)) return n;
  if (/^(lb|pound)/.test(unit)) return n * 0.4536;
  if (unit) return n / 1000;
  return n >= 50 ? n / 1000 : n;
}

/** L x W x H in cm from text like "22 x 12 x 15 cm" (mm and inches are converted). */
export function parseDimensionsCm(value: string | undefined | null): [number, number, number] | null {
  if (!value) return null;
  const s = String(value).toLowerCase();
  const nums = s.match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  if (nums.length < 3 || nums.slice(0, 3).some((n) => !(n > 0))) return null;
  const factor = /\bmm\b/.test(s) ? 0.1 : /\b(in|inch|inches)\b|"/.test(s) ? 2.54 : 1;
  return [nums[0] * factor, nums[1] * factor, nums[2] * factor];
}

/** Volumetric weight in kg, as marketplaces count it: L x W x H (cm) / 5000. */
export const volumetricKg = (d: [number, number, number]) => (d[0] * d[1] * d[2]) / 5000;

export type ShippingWeight = { kg: number; basis: "actual" | "volumetric" | "assumed" };

/** The weight a marketplace bills: the higher of actual and volumetric. Missing both = 0.5 kg, flagged. */
export function billableWeight(weight: string | undefined, dimensions: string | undefined): ShippingWeight {
  const actual = parseWeightKg(weight);
  const dims = parseDimensionsCm(dimensions);
  const vol = dims ? volumetricKg(dims) : null;
  if (actual === null && vol === null) return { kg: 0.5, basis: "assumed" };
  if (vol !== null && (actual === null || vol > actual)) return { kg: vol, basis: "volumetric" };
  return { kg: actual!, basis: "actual" };
}

// ---------------------------------------------------------------------------
// Profit for one SKU on one marketplace
// ---------------------------------------------------------------------------

export type SkuCosts = { unitCost: number; packagingCost: number; otherCost: number };

export type PricingProduct = {
  sku: string;
  name: string;
  category?: string;
  mrp?: number;
  sellingPrice?: number;
  gstRate?: number;
  weight?: string;
  dimensions?: string;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function commissionPct(fees: MarketplaceFees, category: string | undefined) {
  const c = (category ?? "").toLowerCase();
  const hit = c ? fees.categoryRates.find((r) => c.includes(r.keyword.toLowerCase())) : undefined;
  return hit ? hit.pct : fees.defaultCommissionPct;
}

export function fixedFeeFor(fees: MarketplaceFees, price: number) {
  for (const s of fees.fixedFees) if (s.upTo === null || price <= s.upTo) return s.fee;
  return fees.fixedFees[fees.fixedFees.length - 1]?.fee ?? 0;
}

export function shippingFeeFor(fees: MarketplaceFees, zone: Zone, kg: number) {
  const z = fees.shipping[zone];
  const extraBlocks = Math.max(0, Math.ceil((kg - 0.5) / 0.5 - 1e-9));
  return z.first500 + extraBlocks * z.extra500;
}

export type Breakdown = {
  price: number;
  gstPct: number;
  /** GST inside the price, paid to the government. */
  outputGst: number;
  priceExGst: number;
  commissionPct: number;
  commission: number;
  fixedFee: number;
  collectionFee: number;
  shippingFee: number;
  /** Commission + fixed + collection + shipping, before GST. */
  fees: number;
  feeGst: number;
  /** Product, packaging and other costs per unit. */
  costs: number;
  /** Profit per unit after GST, fees and costs. */
  profit: number;
  /** Profit as a share of the selling price. */
  marginPct: number;
  /** What the marketplace pays into the bank per unit (before costs). */
  payout: number;
};

/** The full money breakdown for selling one unit at `price`. */
export function breakdownAt(
  price: number,
  product: Pick<PricingProduct, "category" | "gstRate">,
  costs: SkuCosts,
  weightKg: number,
  marketplace: Marketplace,
  settings: PricingSettings,
): Breakdown {
  const fees = settings[marketplace];
  const gstPct = product.gstRate ?? settings.fallbackGstPct;
  const priceExGst = price / (1 + gstPct / 100);
  const pct = price <= fees.commissionFreeUpTo ? 0 : commissionPct(fees, product.category);
  const commission = (price * pct) / 100;
  const fixedFee = fixedFeeFor(fees, price);
  const collectionFee = (price * fees.collectionPct) / 100;
  const shippingFee = shippingFeeFor(fees, settings.zone, weightKg);
  const totalFees = commission + fixedFee + collectionFee + shippingFee;
  const feeGst = (totalFees * settings.feeGstPct) / 100;
  const totalCosts = costs.unitCost + costs.packagingCost + costs.otherCost;
  const profit = priceExGst - totalFees - (settings.feeGstClaimable ? 0 : feeGst) - totalCosts;
  const withheld = (priceExGst * (settings.tcsPct + settings.tdsPct)) / 100;
  return {
    price: round2(price),
    gstPct,
    outputGst: round2(price - priceExGst),
    priceExGst: round2(priceExGst),
    commissionPct: pct,
    commission: round2(commission),
    fixedFee: round2(fixedFee),
    collectionFee: round2(collectionFee),
    shippingFee: round2(shippingFee),
    fees: round2(totalFees),
    feeGst: round2(feeGst),
    costs: round2(totalCosts),
    profit: round2(profit),
    marginPct: price > 0 ? Math.round((profit / price) * 1000) / 10 : 0,
    payout: round2(price - totalFees - feeGst - withheld),
  };
}

// ---------------------------------------------------------------------------
// Competitor prices
// ---------------------------------------------------------------------------

export const COMPETITOR_MARKETPLACES = ["amazon", "flipkart", "website", "other"] as const;
export type CompetitorMarketplace = (typeof COMPETITOR_MARKETPLACES)[number];
export const COMPETITOR_MARKETPLACE_LABELS: Record<CompetitorMarketplace, string> = {
  amazon: "Amazon.in",
  flipkart: "Flipkart",
  website: "Brand website",
  other: "Other",
};

export type CompetitorPrice = { marketplace: CompetitorMarketplace; competitor: string; price: number };

export type CompetitorStats = {
  count: number;
  min: number;
  median: number;
  max: number;
  /** "marketplace" when the numbers come from the same marketplace, "all" when from every source. */
  scope: "marketplace" | "all";
};

export function median(values: number[]) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Stats for one marketplace's competitors, or every competitor when that marketplace has none. */
export function competitorStats(prices: CompetitorPrice[], marketplace: Marketplace): CompetitorStats | null {
  const same = prices.filter((p) => p.marketplace === marketplace);
  const use = same.length ? same : prices;
  if (!use.length) return null;
  const values = use.map((p) => p.price);
  return {
    count: values.length,
    min: Math.min(...values),
    median: round2(median(values)),
    max: Math.max(...values),
    scope: same.length ? "marketplace" : "all",
  };
}

export type Position = "cheapest" | "below_median" | "at_median" | "above_median" | "most_expensive";
export const POSITION_LABELS: Record<Position, string> = {
  cheapest: "Cheapest",
  below_median: "Below market",
  at_median: "At market",
  above_median: "Above market",
  most_expensive: "Most expensive",
};

/** Where a price sits against competitors. Within 2% of the median counts as "at market". */
export function positionOf(price: number, stats: CompetitorStats): Position {
  if (price < stats.min) return "cheapest";
  if (price > stats.max) return "most_expensive";
  const gap = (price - stats.median) / stats.median;
  if (Math.abs(gap) <= 0.02) return "at_median";
  return gap < 0 ? "below_median" : "above_median";
}

// ---------------------------------------------------------------------------
// Recommended price
// ---------------------------------------------------------------------------

/** Shopper-friendly prices to try: ...9 below ₹1,000, ...49/...99 up to ₹5,000, ...99 above. */
export function candidatePrices(cap: number): number[] {
  const out: number[] = [];
  for (let p = 9; p <= Math.min(cap, 999); p += 10) out.push(p);
  for (let p = 1049; p <= Math.min(cap, 4999); p += 50) out.push(p);
  for (let p = 5099; p <= cap; p += 100) out.push(p);
  return out;
}

export type RecommendationStatus =
  | "no_cost" // can't recommend without a unit cost
  | "unreachable" // the target margin can't be reached at or below MRP
  | "meets_target_market" // a price at or below the market median keeps the target margin
  | "above_market" // the target margin needs a price above the market median
  | "meets_target"; // no competitor data: lowest price meeting the target, or the current price if it already does

export type Recommendation = {
  status: RecommendationStatus;
  price: number | null;
  /** Lowest shopper-friendly price that doesn't lose money. */
  breakEven: number | null;
  /** Lowest shopper-friendly price that keeps the target margin. */
  targetPrice: number | null;
  action: "raise" | "lower" | "keep" | null;
  reason: string;
};

const inr = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function recommendPrice(args: {
  current: number | undefined;
  mrp: number | undefined;
  hasCost: boolean;
  stats: CompetitorStats | null;
  targetMarginPct: number;
  marginAt: (price: number) => { profit: number; marginPct: number };
}): Recommendation {
  const { current, mrp, stats, targetMarginPct, marginAt } = args;
  if (!args.hasCost) {
    return { status: "no_cost", price: null, breakEven: null, targetPrice: null, action: null, reason: "Add the unit cost to get a recommended price." };
  }
  const cap = mrp ?? Math.max(current ?? 0, stats?.max ?? 0, 1000) * 3;
  const candidates = candidatePrices(cap);
  // Allow the MRP itself (often not a ...9 price) as the last option.
  if (mrp && !candidates.includes(mrp)) candidates.push(mrp);
  const meets = (p: number) => marginAt(p).marginPct >= targetMarginPct;
  const breakEven = candidates.find((p) => marginAt(p).profit >= 0) ?? null;
  const targetPrice = candidates.find(meets) ?? null;
  const actionFor = (p: number) => (current === undefined ? null : p === current ? "keep" : p > current ? "raise" : "lower");

  if (targetPrice === null) {
    return {
      status: "unreachable",
      price: null,
      breakEven,
      targetPrice,
      action: null,
      reason: mrp
        ? `A ${targetMarginPct}% margin can't be reached at or below the MRP of ${inr(mrp)}. Lower costs or revisit the MRP.`
        : `A ${targetMarginPct}% margin can't be reached at a realistic price. Check the costs.`,
    };
  }

  if (stats) {
    if (targetPrice <= stats.median) {
      // Highest price at or below the market median that still keeps the target margin.
      const best = candidates.filter((p) => p <= stats.median && meets(p)).pop() ?? targetPrice;
      const price = current !== undefined && current <= stats.median && meets(current) && Math.abs(best - current) / current <= 0.02 ? current : best;
      return {
        status: "meets_target_market",
        price,
        breakEven,
        targetPrice,
        action: actionFor(price),
        reason: `Highest price at or below the market median (${inr(stats.median)}) that keeps at least ${targetMarginPct}% margin.`,
      };
    }
    return {
      status: "above_market",
      price: targetPrice,
      breakEven,
      targetPrice,
      action: actionFor(targetPrice),
      reason: `Keeping ${targetMarginPct}% margin needs ${inr(targetPrice)}, above the market median of ${inr(stats.median)}. Justify it as a premium product or bring costs down.`,
    };
  }

  if (current !== undefined && meets(current)) {
    return {
      status: "meets_target",
      price: current,
      breakEven,
      targetPrice,
      action: "keep",
      reason: `The current price already keeps at least ${targetMarginPct}% margin. Add competitor prices to check it against the market.`,
    };
  }
  return {
    status: "meets_target",
    price: targetPrice,
    breakEven,
    targetPrice,
    action: actionFor(targetPrice),
    reason: `Lowest price that keeps ${targetMarginPct}% margin. Add competitor prices to check it against the market.`,
  };
}

// ---------------------------------------------------------------------------
// One SKU, both marketplaces
// ---------------------------------------------------------------------------

export type ChannelResult = {
  marketplace: Marketplace;
  /** Breakdown at the current selling price, when the sheet has one and costs are known. */
  current: Breakdown | null;
  competitors: CompetitorStats | null;
  position: Position | null;
  /** Current price vs competitor median, in %. Positive = more expensive. */
  gapPct: number | null;
  recommendation: Recommendation;
  /** Breakdown at the recommended price. */
  atRecommended: Breakdown | null;
  notes: string[];
};

export type SkuPricing = {
  sku: string;
  name: string;
  category: string | null;
  mrp: number | null;
  sellingPrice: number | null;
  gstPct: number;
  gstAssumed: boolean;
  weight: ShippingWeight;
  costs: SkuCosts | null;
  channels: Record<Marketplace, ChannelResult>;
  flags: string[];
};

export function priceSku(product: PricingProduct, costs: SkuCosts | null, competitors: CompetitorPrice[], settings: PricingSettings): SkuPricing {
  const weight = billableWeight(product.weight, product.dimensions);
  const gstAssumed = product.gstRate === undefined;
  const flags: string[] = [];
  if (!costs) flags.push("Unit cost missing: margins can't be worked out.");
  if (product.sellingPrice === undefined) flags.push("No selling price in the sheet.");
  if (gstAssumed) flags.push(`No GST rate in the sheet: ${settings.fallbackGstPct}% assumed.`);
  if (weight.basis === "assumed") flags.push("No weight or dimensions: shipping estimated for 0.5 kg.");
  if (product.mrp !== undefined && product.sellingPrice !== undefined && product.sellingPrice > product.mrp) {
    flags.push("Selling price is above MRP, which isn't allowed in India.");
  }

  const channel = (m: Marketplace): ChannelResult => {
    const c = costs ?? { unitCost: 0, packagingCost: 0, otherCost: 0 };
    const at = (p: number) => breakdownAt(p, product, c, weight.kg, m, settings);
    const stats = competitorStats(competitors, m);
    const sp = product.sellingPrice;
    const current = costs && sp !== undefined ? at(sp) : null;
    const notes: string[] = [];
    const fees = settings[m];
    if (current && current.profit < 0) notes.push(`Loses ${inr(-current.profit)} per unit at the current price.`);
    // The commission-free limit is a cliff: just above it, commission applies to the whole price.
    if (costs && sp !== undefined && fees.commissionFreeUpTo > 0 && sp > fees.commissionFreeUpTo && sp <= fees.commissionFreeUpTo * 1.25) {
      const below = Math.floor(fees.commissionFreeUpTo / 10) * 10 - 1;
      const atBelow = at(below);
      if (current && atBelow.profit > current.profit) {
        notes.push(`At ${inr(below)} (no commission) you'd keep ${inr(atBelow.profit - current.profit)} more per unit than at ${inr(sp)}.`);
      }
    }
    if (stats?.scope === "all") notes.push(`No ${MARKETPLACE_LABELS[m]} competitor prices: compared with all ${stats.count} entered.`);
    const recommendation = recommendPrice({
      current: sp,
      mrp: product.mrp,
      hasCost: Boolean(costs),
      stats,
      targetMarginPct: settings.targetMarginPct,
      marginAt: (p) => at(p),
    });
    return {
      marketplace: m,
      current,
      competitors: stats,
      position: stats && sp !== undefined ? positionOf(sp, stats) : null,
      gapPct: stats && sp !== undefined ? Math.round(((sp - stats.median) / stats.median) * 1000) / 10 : null,
      recommendation,
      atRecommended: costs && recommendation.price !== null ? at(recommendation.price) : null,
      notes,
    };
  };

  return {
    sku: product.sku,
    name: product.name,
    category: product.category ?? null,
    mrp: product.mrp ?? null,
    sellingPrice: product.sellingPrice ?? null,
    gstPct: product.gstRate ?? settings.fallbackGstPct,
    gstAssumed,
    weight,
    costs,
    channels: { amazon: channel("amazon"), flipkart: channel("flipkart") },
    flags,
  };
}

// ---------------------------------------------------------------------------
// Catalogue summary (what the positioning report is built on)
// ---------------------------------------------------------------------------

export type PricingSummary = {
  skuCount: number;
  withCost: number;
  withCompetitors: number;
  lossMaking: Record<Marketplace, number>;
  belowTarget: Record<Marketplace, number>;
  averageMarginPct: Record<Marketplace, number | null>;
  positions: Record<Position, number>;
  actions: { raise: number; lower: number; keep: number };
};

export function summarisePricing(rows: SkuPricing[], settings: PricingSettings): PricingSummary {
  const positions = { cheapest: 0, below_median: 0, at_median: 0, above_median: 0, most_expensive: 0 } as Record<Position, number>;
  const actions = { raise: 0, lower: 0, keep: 0 };
  const lossMaking = { amazon: 0, flipkart: 0 };
  const belowTarget = { amazon: 0, flipkart: 0 };
  const averageMarginPct = { amazon: null, flipkart: null } as Record<Marketplace, number | null>;
  for (const m of MARKETPLACES) {
    const margins = rows.map((r) => r.channels[m].current?.marginPct).filter((x): x is number => x !== undefined);
    averageMarginPct[m] = margins.length ? Math.round((margins.reduce((s, x) => s + x, 0) / margins.length) * 10) / 10 : null;
    for (const r of rows) {
      const cur = r.channels[m].current;
      if (cur && cur.profit < 0) lossMaking[m] += 1;
      if (cur && cur.marginPct < settings.targetMarginPct) belowTarget[m] += 1;
    }
  }
  for (const r of rows) {
    // Positions and actions are counted on Amazon, falling back to Flipkart.
    const c = r.channels.amazon.position ? r.channels.amazon : r.channels.flipkart;
    if (c.position) positions[c.position] += 1;
    const a = r.channels.amazon.recommendation.action;
    if (a) actions[a] += 1;
  }
  return {
    skuCount: rows.length,
    withCost: rows.filter((r) => r.costs).length,
    withCompetitors: rows.filter((r) => r.channels.amazon.competitors || r.channels.flipkart.competitors).length,
    lossMaking,
    belowTarget,
    averageMarginPct,
    positions,
    actions,
  };
}
