// Market Research agent: plain code, pure, so the browser can preview an
// uploaded file and the server re-checks everything.
//
// Reads competitor listing exports (Helium 10 / Jungle Scout Black Box or
// X-Ray, a sheet the team filled in by hand...) and keyword files (Amazon
// Brand Analytics search terms, Search Query Performance, Helium 10 Magnet /
// Cerebro, an Amazon or Flipkart ad search term report), then works out the
// category landscape: price bands per marketplace, where the brand's own
// prices sit, the competitor shortlist and the biggest search terms.
// Claude only interprets these numbers (and, if switched on, web research).

import { parseNumber } from "./product-intelligence";

export const RESEARCH_MARKETPLACES = [
  "amazon",
  "flipkart",
  "myntra",
  "ajio",
  "nykaa",
  "meesho",
  "jiomart",
  "tata_cliq",
  "firstcry",
  "blinkit",
  "zepto",
  "swiggy_instamart",
  "bigbasket",
  "own_website",
  "other",
] as const;
export type ResearchMarketplace = (typeof RESEARCH_MARKETPLACES)[number];

export const RESEARCH_MARKETPLACE_LABELS: Record<ResearchMarketplace, string> = {
  amazon: "Amazon.in",
  flipkart: "Flipkart",
  myntra: "Myntra",
  ajio: "AJIO",
  nykaa: "Nykaa",
  meesho: "Meesho",
  jiomart: "JioMart",
  tata_cliq: "Tata CLiQ",
  firstcry: "FirstCry",
  blinkit: "Blinkit",
  zepto: "Zepto",
  swiggy_instamart: "Swiggy Instamart",
  bigbasket: "BigBasket",
  own_website: "Own website (D2C)",
  other: "Other",
};

/** Sensible first picks per brand category, before the team saves a brief. */
export function defaultMarketplaces(category: string): ResearchMarketplace[] {
  const c = category.toLowerCase();
  if (/fashion|apparel|footwear|jewel/.test(c)) return ["amazon", "flipkart", "myntra", "ajio"];
  if (/beauty|personal care/.test(c)) return ["amazon", "flipkart", "nykaa"];
  if (/food|beverage|health|wellness/.test(c)) return ["amazon", "flipkart", "blinkit", "zepto"];
  if (/baby|kids/.test(c)) return ["amazon", "flipkart", "firstcry"];
  return ["amazon", "flipkart"];
}

export const researchMarketplaceLabel = (m: string) => RESEARCH_MARKETPLACE_LABELS[m as ResearchMarketplace] ?? m;

export type ResearchUploadKind = "competitors" | "keywords";
export const RESEARCH_UPLOAD_KIND_LABELS: Record<ResearchUploadKind, string> = {
  competitors: "Competitor listings",
  keywords: "Search terms / keywords",
};

export const MAX_RESEARCH_LINES = 5000;

export type CompetitorListing = {
  competitor: string | null;
  title: string | null;
  product_id: string | null;
  price: number | null;
  mrp: number | null;
  rating: number | null;
  reviews: number | null;
  sales_rank: number | null;
  monthly_units: number | null;
  monthly_revenue: number | null;
  url: string | null;
};

export type KeywordLine = {
  keyword: string;
  search_volume: number | null;
  search_rank: number | null;
  impressions: number | null;
  clicks: number | null;
  purchases: number | null;
  competing_products: number | null;
};

// ---------------------------------------------------------------------------
// Reading files
// ---------------------------------------------------------------------------

const squash = (h: string) => h.toLowerCase().replace(/[\s_\-().:/#%₹?*]/g, "");

// Aliases in order of preference: when a file has two matching columns, the earlier alias wins.
const LISTING_COLUMNS = {
  competitor: ["brand", "brandname", "competitor", "competitorbrand", "seller", "sellername", "manufacturer", "storename"],
  title: ["productdetails", "title", "producttitle", "productname", "listingtitle", "name", "product", "itemname"],
  product_id: ["asin", "fsn", "productid", "styleid", "listingid", "itemid", "sku"],
  price: ["price", "sellingprice", "priceinr", "pricers", "saleprice", "currentprice", "buyboxprice", "offerprice", "fbaprice"],
  mrp: ["mrp", "listprice", "maximumretailprice", "originalprice", "strikethroughprice"],
  rating: ["rating", "reviewrating", "averagerating", "avgrating", "stars", "starrating", "ratings"],
  reviews: ["reviewcount", "reviews", "numberofreviews", "ratingscount", "ratingcount", "noofreviews", "totalreviews", "numberofratings", "noofratings"],
  sales_rank: ["bsr", "bestsellerrank", "salesrank", "rank", "categoryrank"],
  monthly_units: ["asinsales", "sales", "monthlysales", "monthlyunits", "unitssold", "estmonthlysales", "estimatedsales", "estsales", "parentlevelsales", "units"],
  monthly_revenue: ["asinrevenue", "revenue", "monthlyrevenue", "estmonthlyrevenue", "estimatedrevenue", "estrevenue", "parentlevelrevenue", "gmv"],
  url: ["url", "link", "producturl", "listingurl", "productlink"],
} as const;

const KEYWORD_COLUMNS = {
  keyword: ["keywordphrase", "searchterm", "searchquery", "customersearchterm", "keyword", "query", "searchkeyword", "keywords", "term"],
  search_volume: ["searchvolume", "searchqueryvolume", "monthlysearchvolume", "volume", "estsearchvolume", "monthlysearches", "searches", "msv"],
  search_rank: ["searchfrequencyrank", "sfr", "searchqueryscore", "rank"],
  impressions: ["impressionstotalcount", "impressions", "views", "totalimpressions"],
  clicks: ["clickstotalcount", "clicks", "totalclicks"],
  purchases: ["purchasestotalcount", "purchases", "orders", "7daytotalorders", "conversions", "unitssold"],
  competing_products: ["competingproducts", "competitors", "numberofproducts", "results", "searchresults"],
} as const;

type HeaderMap<C extends Record<string, readonly string[]>> = Partial<Record<keyof C, number>>;

function mapHeaders<C extends Record<string, readonly string[]>>(headers: string[], columns: C): HeaderMap<C> {
  const map: HeaderMap<C> = {};
  const rank: Partial<Record<keyof C, number>> = {};
  const taken = new Set<number>();
  // Columns are matched in order, and a header used once isn't used again ("Sales" is units, not revenue).
  for (const col of Object.keys(columns) as (keyof C)[]) {
    headers.forEach((h, i) => {
      if (taken.has(i)) return;
      const key = squash(h);
      if (!key) return;
      const at = columns[col].indexOf(key);
      if (at === -1) return;
      if (rank[col] === undefined || at < rank[col]!) {
        if (map[col] !== undefined) taken.delete(map[col]!);
        map[col] = i;
        rank[col] = at;
        taken.add(i);
      }
    });
  }
  return map;
}

const cellText = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());

function findHeader<C extends Record<string, readonly string[]>>(grid: unknown[][], columns: C, ok: (m: HeaderMap<C>) => boolean) {
  for (let i = 0; i < Math.min(grid.length, 12); i++) {
    const map = mapHeaders(grid[i].map(cellText), columns);
    if (ok(map)) return { index: i, map };
  }
  return null;
}

const listingHeader = (grid: unknown[][]) =>
  findHeader(grid, LISTING_COLUMNS, (m) => (m.title !== undefined || m.product_id !== undefined || m.competitor !== undefined) && (m.price !== undefined || m.reviews !== undefined || m.monthly_revenue !== undefined || m.sales_rank !== undefined));
const keywordHeader = (grid: unknown[][]) =>
  findHeader(grid, KEYWORD_COLUMNS, (m) => m.keyword !== undefined && (m.search_volume !== undefined || m.search_rank !== undefined || m.impressions !== undefined || m.clicks !== undefined));

/** Guesses what a file holds and, from its name, the marketplace. */
export function guessResearchFile(grid: unknown[][], fileName = ""): { kind: ResearchUploadKind; marketplace: ResearchMarketplace } {
  const kw = keywordHeader(grid);
  const listing = listingHeader(grid);
  const kind: ResearchUploadKind = kw && (!listing || listing.map.price === undefined) ? "keywords" : "competitors";
  const name = fileName.toLowerCase();
  const marketplace =
    (RESEARCH_MARKETPLACES.find((m) => m !== "other" && m !== "own_website" && name.includes(m.replace("_", ""))) as ResearchMarketplace | undefined) ??
    (/\bfk[_\-\s.]|fsn/.test(name) ? "flipkart" : "amazon");
  return { kind, marketplace };
}

const num = (v: unknown) => {
  const n = parseNumber(v);
  return n === undefined ? null : n;
};
const positive = (v: unknown, max: number) => {
  const n = num(v);
  return n !== null && n > 0 && n < max ? Math.round(n * 100) / 100 : null;
};
const whole = (v: unknown, min: number, max: number) => {
  const n = num(v);
  return n !== null && n >= min && n <= max ? Math.round(n) : null;
};
const clip = (s: string, max: number) => (s ? s.slice(0, max) : null);
const isTotalRow = (cells: string[]) => cells.slice(0, 3).some((c) => /^(grand\s*)?totals?:?$/i.test(c));

export type ResearchSheet<T> = { lines: T[]; problems: string[] };

/** Reads competing listings: needs a title, product id or brand on each line. */
export function readCompetitorSheet(grid: unknown[][]): ResearchSheet<CompetitorListing> {
  const header = listingHeader(grid);
  if (!header) {
    return { lines: [], problems: ["No product title, ASIN/FSN or brand column next to a price, reviews, rank or revenue column was found in the first rows."] };
  }
  const { map } = header;
  const get = (row: unknown[], col: keyof typeof LISTING_COLUMNS) => (map[col] === undefined ? undefined : row[map[col]!]);
  const lines: CompetitorListing[] = [];
  const problems: string[] = [];
  grid.slice(header.index + 1).forEach((row, i) => {
    const cells = row.map(cellText);
    if (!cells.some(Boolean) || isTotalRow(cells)) return;
    const title = clip(cellText(get(row, "title")), 300);
    const product_id = clip(cellText(get(row, "product_id")).toUpperCase(), 64);
    const competitor = clip(cellText(get(row, "competitor")), 120);
    if (!title && !product_id && !competitor) {
      problems.push(`Row ${header.index + i + 2}: no title, product id or brand`);
      return;
    }
    // Ratings often come as "4.3 out of 5 stars".
    const ratingText = cellText(get(row, "rating"));
    const ratingMatch = /^(\d(\.\d+)?)/.exec(ratingText);
    const rating = ratingMatch ? Number(ratingMatch[1]) : null;
    const url = cellText(get(row, "url"));
    lines.push({
      competitor,
      title,
      product_id,
      price: positive(get(row, "price"), 10_000_000),
      mrp: positive(get(row, "mrp"), 10_000_000),
      rating: rating !== null && rating >= 0 && rating <= 5 ? rating : null,
      reviews: whole(get(row, "reviews"), 0, 100_000_000),
      sales_rank: whole(get(row, "sales_rank"), 1, 100_000_000),
      monthly_units: whole(get(row, "monthly_units"), 0, 100_000_000),
      monthly_revenue: (() => {
        const n = num(get(row, "monthly_revenue"));
        return n !== null && n >= 0 && n < 1e12 ? Math.round(n * 100) / 100 : null;
      })(),
      url: /^https?:\/\//i.test(url) && url.length <= 1000 ? url : null,
    });
  });
  return { lines, problems };
}

/** Reads search terms and their demand. */
export function readKeywordSheet(grid: unknown[][]): ResearchSheet<KeywordLine> {
  const header = keywordHeader(grid);
  if (!header) {
    return { lines: [], problems: ["No search term column next to a search volume, search frequency rank, impressions or clicks column was found in the first rows."] };
  }
  const { map } = header;
  const get = (row: unknown[], col: keyof typeof KEYWORD_COLUMNS) => (map[col] === undefined ? undefined : row[map[col]!]);
  // The same term can appear on several lines (per campaign in ad reports): add them up.
  const byTerm = new Map<string, KeywordLine>();
  const problems: string[] = [];
  const add = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
  grid.slice(header.index + 1).forEach((row, i) => {
    const cells = row.map(cellText);
    if (!cells.some(Boolean) || isTotalRow(cells)) return;
    const keyword = cellText(get(row, "keyword")).replace(/\s+/g, " ").toLowerCase().slice(0, 300);
    if (!keyword) {
      problems.push(`Row ${header.index + i + 2}: no search term`);
      return;
    }
    const line: KeywordLine = {
      keyword,
      search_volume: whole(get(row, "search_volume"), 0, 10_000_000_000),
      search_rank: whole(get(row, "search_rank"), 1, 100_000_000),
      impressions: whole(get(row, "impressions"), 0, 1e15),
      clicks: whole(get(row, "clicks"), 0, 1e15),
      purchases: whole(get(row, "purchases"), 0, 1e15),
      competing_products: whole(get(row, "competing_products"), 0, 100_000_000),
    };
    const seen = byTerm.get(keyword);
    if (!seen) byTerm.set(keyword, line);
    else {
      seen.impressions = add(seen.impressions, line.impressions);
      seen.clicks = add(seen.clicks, line.clicks);
      seen.purchases = add(seen.purchases, line.purchases);
      seen.search_volume ??= line.search_volume;
      seen.search_rank = seen.search_rank === null ? line.search_rank : line.search_rank === null ? seen.search_rank : Math.min(seen.search_rank, line.search_rank);
      seen.competing_products ??= line.competing_products;
    }
  });
  return { lines: [...byTerm.values()], problems };
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

export type ResearchBrief = {
  focus: string | null;
  target_marketplaces: ResearchMarketplace[];
  price_min: number | null;
  price_max: number | null;
  known_competitors: string | null;
  notes: string | null;
  web_research: boolean;
};

export type StoredListing = CompetitorListing & { marketplace: string };
export type StoredKeyword = KeywordLine & { marketplace: string };
/** A competitor price typed in or uploaded in the Pricing agent. */
export type PricingCompetitorPrice = { marketplace: string; competitor: string; product: string | null; price: number };
/** A search term from an uploaded ad report (Ads agent). */
export type AdSearchTerm = { marketplace: string; search_term: string; impressions: number; clicks: number; orders: number };
export type OwnProduct = { sku: string; name: string; category: string | null; selling_price: number; mrp: number };

export type PriceBand = { count: number; min: number; p25: number; median: number; p75: number; max: number };

export type CompetitorSummary = {
  name: string;
  marketplaces: string[];
  listings: number;
  medianPrice: number | null;
  avgRating: number | null;
  reviews: number;
  bestRank: number | null;
  monthlyRevenue: number | null;
  monthlyUnits: number | null;
  /** Share of all estimated revenue in the uploaded listings, when revenue is known. */
  revenueSharePct: number | null;
  sources: ("uploaded listings" | "pricing agent" | "named in the brief")[];
};

export type KeywordSummary = {
  keyword: string;
  marketplace: string;
  searchVolume: number | null;
  searchRank: number | null;
  impressions: number | null;
  clicks: number | null;
  purchases: number | null;
  competingProducts: number | null;
  /** Mentions a competitor's brand name. */
  branded: boolean;
  source: "keyword file" | "ad report";
};

export type MarketplaceLandscape = {
  marketplace: string;
  listings: number;
  priceBand: PriceBand | null;
  avgDiscountPct: number | null;
  medianRating: number | null;
  listingsUnder4Stars: number;
  medianReviews: number | null;
  totalMonthlyRevenue: number | null;
  /** Share of estimated revenue held by the three biggest brands. */
  top3SharePct: number | null;
};

export type MarketAnalysis = {
  landscape: MarketplaceLandscape[];
  /** The brand's own selling prices, from the product catalogue. */
  ownPrices: PriceBand | null;
  /** Where the brand's median price sits against the competitor median, per marketplace. */
  pricePosition: { marketplace: string; ownMedian: number; competitorMedian: number; gapPct: number; position: "below" | "in_line" | "above" }[];
  competitors: CompetitorSummary[];
  keywords: KeywordSummary[];
  keywordTotals: { terms: number; withVolume: number; totalVolume: number | null; branded: number };
  /** What the numbers suggest, worked out by code; Claude turns these into opportunity notes. */
  signals: string[];
  coverage: { listings: number; keywords: number; pricingPrices: number; adTerms: number; ownProducts: number };
  notes: string[];
};

const round = (n: number, dp = 0) => Math.round(n * 10 ** dp) / 10 ** dp;

function quantile(sorted: number[], q: number) {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function priceBand(values: number[]): PriceBand | null {
  const v = values.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!v.length) return null;
  return { count: v.length, min: round(v[0]), p25: round(quantile(v, 0.25)), median: round(quantile(v, 0.5)), p75: round(quantile(v, 0.75)), max: round(v[v.length - 1]) };
}

const median = (values: number[]) => {
  const v = [...values].sort((a, b) => a - b);
  return v.length ? quantile(v, 0.5) : null;
};

/** Brand names compare loosely: "Prestige", "PRESTIGE " and "Prestige India" are the same competitor. */
export const brandKey = (s: string) =>
  s
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .replace(/\b(india|pvt|private|ltd|limited|llp|store|official|the|co|company)\b/g, "")
    .replace(/[^a-z0-9]/g, "");

export function splitCompetitorNames(text: string | null): string[] {
  if (!text) return [];
  return [...new Set(text.split(/[,;\n|]+/).map((s) => s.trim()).filter((s) => s.length >= 2))].slice(0, 20);
}

export function analyseMarket(input: {
  brandName: string;
  brief: ResearchBrief;
  listings: StoredListing[];
  keywords: StoredKeyword[];
  pricingPrices: PricingCompetitorPrice[];
  adTerms: AdSearchTerm[];
  ownProducts: OwnProduct[];
}): MarketAnalysis {
  const { brief } = input;
  const ownKey = brandKey(input.brandName);
  const isOwn = (name: string | null) => Boolean(name && ownKey && brandKey(name) === ownKey);
  const listings = input.listings.filter((l) => !isOwn(l.competitor));
  const ownListings = input.listings.filter((l) => isOwn(l.competitor));
  const notes: string[] = [];
  const signals: string[] = [];

  // Landscape per marketplace (uploaded listings, plus pricing-agent prices for the price band).
  const mkts = [...new Set([...listings.map((l) => l.marketplace), ...input.pricingPrices.map((p) => p.marketplace)])];
  const landscape: MarketplaceLandscape[] = mkts.map((m) => {
    const ls = listings.filter((l) => l.marketplace === m);
    const prices = [...ls.map((l) => l.price), ...input.pricingPrices.filter((p) => p.marketplace === m).map((p) => p.price)].filter((p): p is number => p !== null);
    const discounts = ls.filter((l) => l.price && l.mrp && l.mrp >= l.price).map((l) => ((l.mrp! - l.price!) / l.mrp!) * 100);
    const ratings = ls.map((l) => l.rating).filter((r): r is number => r !== null);
    const reviews = ls.map((l) => l.reviews).filter((r): r is number => r !== null);
    const withRevenue = ls.filter((l) => l.monthly_revenue !== null);
    const total = withRevenue.reduce((a, l) => a + l.monthly_revenue!, 0);
    const byBrand = new Map<string, number>();
    for (const l of withRevenue) {
      const k = brandKey(l.competitor ?? l.title ?? "");
      byBrand.set(k, (byBrand.get(k) ?? 0) + l.monthly_revenue!);
    }
    const top3 = [...byBrand.values()].sort((a, b) => b - a).slice(0, 3).reduce((a, b) => a + b, 0);
    const med = median(ratings);
    const medRev = median(reviews);
    return {
      marketplace: m,
      listings: ls.length,
      priceBand: priceBand(prices),
      avgDiscountPct: discounts.length ? round(discounts.reduce((a, b) => a + b, 0) / discounts.length) : null,
      medianRating: med === null ? null : round(med, 1),
      listingsUnder4Stars: ratings.filter((r) => r < 4).length,
      medianReviews: medRev === null ? null : Math.round(medRev),
      totalMonthlyRevenue: withRevenue.length ? Math.round(total) : null,
      top3SharePct: withRevenue.length >= 5 && total > 0 && byBrand.size > 3 ? round((top3 / total) * 100) : null,
    };
  });

  // The brand's own prices: the catalogue, or its own listings in the uploaded files.
  const ownPriceList = input.ownProducts.length ? input.ownProducts.map((p) => p.selling_price) : ownListings.map((l) => l.price).filter((p): p is number => p !== null);
  const ownPrices = priceBand(ownPriceList);
  const pricePosition = ownPrices
    ? landscape
        .filter((l) => l.priceBand && l.priceBand.count >= 3)
        .map((l) => {
          const gapPct = round(((ownPrices.median - l.priceBand!.median) / l.priceBand!.median) * 100);
          return { marketplace: l.marketplace, ownMedian: ownPrices.median, competitorMedian: l.priceBand!.median, gapPct, position: gapPct < -10 ? ("below" as const) : gapPct > 10 ? ("above" as const) : ("in_line" as const) };
        })
    : [];

  // Competitor shortlist.
  const comp = new Map<string, { name: string; mk: Set<string>; ls: StoredListing[]; prices: number[]; sources: Set<CompetitorSummary["sources"][number]> }>();
  const entry = (name: string) => {
    const k = brandKey(name);
    if (!k || k === ownKey) return null;
    let e = comp.get(k);
    if (!e) comp.set(k, (e = { name: name.trim(), mk: new Set(), ls: [], prices: [], sources: new Set() }));
    return e;
  };
  for (const l of listings) {
    if (!l.competitor) continue;
    const e = entry(l.competitor);
    if (!e) continue;
    e.mk.add(l.marketplace);
    e.ls.push(l);
    if (l.price) e.prices.push(l.price);
    e.sources.add("uploaded listings");
  }
  for (const p of input.pricingPrices) {
    const e = entry(p.competitor);
    if (!e) continue;
    e.mk.add(p.marketplace);
    e.prices.push(p.price);
    e.sources.add("pricing agent");
  }
  for (const name of splitCompetitorNames(brief.known_competitors)) entry(name)?.sources.add("named in the brief");

  const allRevenue = listings.reduce((a, l) => a + (l.monthly_revenue ?? 0), 0);
  const competitors: CompetitorSummary[] = [...comp.values()].map((e) => {
    const ratings = e.ls.map((l) => l.rating).filter((r): r is number => r !== null);
    const revenue = e.ls.filter((l) => l.monthly_revenue !== null);
    const units = e.ls.filter((l) => l.monthly_units !== null);
    const ranks = e.ls.map((l) => l.sales_rank).filter((r): r is number => r !== null);
    const monthlyRevenue = revenue.length ? Math.round(revenue.reduce((a, l) => a + l.monthly_revenue!, 0)) : null;
    const medPrice = median(e.prices);
    return {
      name: e.name,
      marketplaces: [...e.mk].sort(),
      listings: e.ls.length,
      medianPrice: medPrice === null ? null : round(medPrice),
      avgRating: ratings.length ? round(ratings.reduce((a, b) => a + b, 0) / ratings.length, 1) : null,
      reviews: e.ls.reduce((a, l) => a + (l.reviews ?? 0), 0),
      bestRank: ranks.length ? Math.min(...ranks) : null,
      monthlyRevenue,
      monthlyUnits: units.length ? units.reduce((a, l) => a + l.monthly_units!, 0) : null,
      revenueSharePct: monthlyRevenue !== null && allRevenue > 0 ? round((monthlyRevenue / allRevenue) * 100, 1) : null,
      sources: [...e.sources],
    };
  });
  // Biggest first: estimated revenue, then reviews (a proxy for sales), then best rank.
  competitors.sort(
    (a, b) =>
      (b.monthlyRevenue ?? -1) - (a.monthlyRevenue ?? -1) ||
      b.reviews - a.reviews ||
      (a.bestRank ?? Infinity) - (b.bestRank ?? Infinity) ||
      b.sources.length - a.sources.length ||
      a.name.localeCompare(b.name),
  );

  // Keywords: keyword files first, ad report search terms where no file covers the term.
  const compKeys = [...comp.keys()].filter((k) => k.length >= 3);
  const branded = (kw: string) => {
    const k = kw.toLowerCase().replace(/[^a-z0-9]/g, "");
    return compKeys.some((c) => k.includes(c)) || Boolean(ownKey.length >= 3 && k.includes(ownKey));
  };
  const keywords: KeywordSummary[] = input.keywords.map((k) => ({
    keyword: k.keyword,
    marketplace: k.marketplace,
    searchVolume: k.search_volume,
    searchRank: k.search_rank,
    impressions: k.impressions,
    clicks: k.clicks,
    purchases: k.purchases,
    competingProducts: k.competing_products,
    branded: branded(k.keyword),
    source: "keyword file",
  }));
  const known = new Set(keywords.map((k) => `${k.marketplace}|${k.keyword}`));
  const adTerms = new Map<string, KeywordSummary>();
  for (const t of input.adTerms) {
    const keyword = t.search_term.trim().toLowerCase().replace(/\s+/g, " ");
    // ASINs and FSNs show up as search terms for product targeting: they aren't demand.
    if (!keyword || /^b0[0-9a-z]{8}$/i.test(keyword) || known.has(`${t.marketplace}|${keyword}`)) continue;
    const key = `${t.marketplace}|${keyword}`;
    const e = adTerms.get(key) ?? { keyword, marketplace: t.marketplace, searchVolume: null, searchRank: null, impressions: 0, clicks: 0, purchases: 0, competingProducts: null, branded: branded(keyword), source: "ad report" as const };
    e.impressions! += t.impressions;
    e.clicks! += t.clicks;
    e.purchases! += t.orders;
    adTerms.set(key, e);
  }
  keywords.push(...adTerms.values());
  const demand = (k: KeywordSummary) => k.searchVolume ?? (k.searchRank !== null ? 1e9 / k.searchRank : null) ?? (k.impressions !== null ? k.impressions / 1000 : 0);
  keywords.sort((a, b) => (a.source === b.source ? 0 : a.source === "keyword file" ? -1 : 1) || demand(b) - demand(a) || a.keyword.localeCompare(b.keyword));
  const withVolume = keywords.filter((k) => k.searchVolume !== null);
  const keywordTotals = {
    terms: keywords.length,
    withVolume: withVolume.length,
    totalVolume: withVolume.length ? withVolume.reduce((a, k) => a + k.searchVolume!, 0) : null,
    branded: keywords.filter((k) => k.branded).length,
  };

  // Signals: facts in the numbers worth an opportunity note.
  for (const l of landscape) {
    const label = researchMarketplaceLabel(l.marketplace);
    if (l.listings >= 5 && l.listingsUnder4Stars / l.listings >= 0.3) {
      signals.push(`${label}: ${l.listingsUnder4Stars} of ${l.listings} competing listings are rated under 4 stars, so shoppers have reason to switch to a better-made product.`);
    }
    if (l.top3SharePct !== null) {
      signals.push(
        l.top3SharePct >= 60
          ? `${label}: the three biggest brands hold ${l.top3SharePct}% of estimated sales in the uploaded listings (a concentrated category).`
          : `${label}: the three biggest brands hold only ${l.top3SharePct}% of estimated sales in the uploaded listings (a fragmented category with room for a new brand).`,
      );
    }
    if (l.medianReviews !== null && l.listings >= 5) {
      signals.push(`${label}: the median competing listing has ${l.medianReviews} reviews${l.medianReviews < 200 ? ", a low bar for a new listing to reach" : ""}.`);
    }
    if (l.avgDiscountPct !== null && l.avgDiscountPct >= 40) signals.push(`${label}: competing listings sell at an average ${l.avgDiscountPct}% below MRP (heavy discounting).`);
  }
  for (const p of pricePosition) {
    if (p.position !== "in_line") {
      signals.push(`${researchMarketplaceLabel(p.marketplace)}: the brand's median price (₹${p.ownMedian.toLocaleString("en-IN")}) is ${Math.abs(p.gapPct)}% ${p.position} the competitor median (₹${p.competitorMedian.toLocaleString("en-IN")}).`);
    }
  }
  if (brief.price_min !== null || brief.price_max !== null) {
    for (const l of landscape) {
      if (!l.priceBand) continue;
      const inBand = listings.filter((x) => x.marketplace === l.marketplace && x.price !== null && (brief.price_min === null || x.price >= brief.price_min) && (brief.price_max === null || x.price <= brief.price_max));
      if (l.listings >= 5) signals.push(`${researchMarketplaceLabel(l.marketplace)}: ${inBand.length} of ${l.listings} competing listings sit inside the brand's target price range.`);
    }
  }
  const generic = keywords.filter((k) => !k.branded && k.source === "keyword file");
  if (keywordTotals.terms && generic.length) {
    signals.push(`${generic.length} of ${keywordTotals.terms} search terms don't name any brand: shoppers are open to choosing a brand on those searches.`);
  }
  const lowCompetition = keywords.filter((k) => k.searchVolume !== null && k.competingProducts !== null && k.competingProducts > 0 && k.searchVolume / k.competingProducts >= 5);
  if (lowCompetition.length) {
    signals.push(`${lowCompetition.length} search terms have at least 5 monthly searches per competing product: ${lowCompetition.slice(0, 5).map((k) => `"${k.keyword}"`).join(", ")}.`);
  }
  const missing = brief.target_marketplaces.filter((m) => !landscape.some((l) => l.marketplace === m && l.listings));
  if (missing.length && listings.length) notes.push(`No competitor listings for ${missing.map(researchMarketplaceLabel).join(", ")} yet. Upload a listing export or a hand-filled sheet for them, or let Claude research them on the web.`);
  if (!listings.length && !input.pricingPrices.length) notes.push("No competitor listings yet: upload a competitor export (Helium 10 Black Box or X-Ray, Jungle Scout, or a filled-in template) for real numbers.");
  if (!keywords.length) notes.push("No search terms yet: upload Amazon Brand Analytics (Search Terms or Search Query Performance), a Helium 10 Magnet/Cerebro export, or an ad search term report in Ads & performance.");
  if (!input.ownProducts.length && !ownListings.length) notes.push("No products in the catalogue: add them (Product catalogue) so the brand's own prices can be compared with competitors.");

  return {
    landscape: landscape.sort((a, b) => b.listings - a.listings),
    ownPrices,
    pricePosition,
    competitors,
    keywords,
    keywordTotals,
    signals,
    coverage: { listings: listings.length, keywords: input.keywords.length, pricingPrices: input.pricingPrices.length, adTerms: adTerms.size, ownProducts: input.ownProducts.length },
    notes,
  };
}
