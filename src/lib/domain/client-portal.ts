// Pure helpers for the client portal. No database access here, so they
// can be unit tested.

export const PORTAL_WINDOW_DAYS = 30;

export type DailyLine = {
  marketplace: string;
  sku: string;
  day: string; // YYYY-MM-DD
  units: number;
  revenue: number;
  cancelled_units: number;
  returned_units: number;
};

export type PeriodTotals = { units: number; revenue: number; returned: number; cancelled: number };

export type SalesSummary = {
  /** The last day with data; the windows end here. Null when there is no data. */
  dataTo: string | null;
  current: PeriodTotals;
  previous: PeriodTotals;
  /** Change in revenue against the previous window, in percent. Null when there is nothing to compare. */
  revenueChangePct: number | null;
  byMarketplace: { marketplace: string; current: PeriodTotals; previous: PeriodTotals }[];
  topSkus: { sku: string; units: number; revenue: number; returned: number }[];
  /** Revenue and units per week, oldest first, for the last 12 weeks with data. */
  weekly: { weekStart: string; revenue: number; units: number }[];
};

const empty = (): PeriodTotals => ({ units: 0, revenue: 0, returned: 0, cancelled: 0 });

function add(t: PeriodTotals, l: DailyLine) {
  t.units += l.units;
  t.revenue += l.revenue;
  t.returned += l.returned_units;
  t.cancelled += l.cancelled_units;
}

function shiftDay(day: string, by: number) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

function weekStartOf(day: string) {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d.toISOString().slice(0, 10);
}

/** Sales of the last 30 days with data against the 30 days before. */
export function summariseSales(lines: DailyLine[], windowDays = PORTAL_WINDOW_DAYS): SalesSummary {
  const dataTo = lines.reduce<string | null>((max, l) => (max === null || l.day > max ? l.day : max), null);
  const current = empty();
  const previous = empty();
  if (!dataTo) return { dataTo, current, previous, revenueChangePct: null, byMarketplace: [], topSkus: [], weekly: [] };

  const currentFrom = shiftDay(dataTo, -(windowDays - 1));
  const previousFrom = shiftDay(currentFrom, -windowDays);
  const markets = new Map<string, { current: PeriodTotals; previous: PeriodTotals }>();
  const skus = new Map<string, { sku: string; units: number; revenue: number; returned: number }>();
  const weeks = new Map<string, { revenue: number; units: number }>();
  let earliest = dataTo;

  for (const l of lines) {
    if (l.day < earliest) earliest = l.day;
    const m = markets.get(l.marketplace) ?? { current: empty(), previous: empty() };
    markets.set(l.marketplace, m);
    if (l.day >= currentFrom) {
      add(current, l);
      add(m.current, l);
      const s = skus.get(l.sku) ?? { sku: l.sku, units: 0, revenue: 0, returned: 0 };
      s.units += l.units;
      s.revenue += l.revenue;
      s.returned += l.returned_units;
      skus.set(l.sku, s);
    } else if (l.day >= previousFrom) {
      add(previous, l);
      add(m.previous, l);
    }
    const wk = weekStartOf(l.day);
    const w = weeks.get(wk) ?? { revenue: 0, units: 0 };
    w.revenue += l.revenue;
    w.units += l.units;
    weeks.set(wk, w);
  }

  // Only compare when the data really reaches back into the previous window.
  const comparable = earliest < currentFrom && previous.revenue > 0;
  const revenueChangePct = comparable ? Math.round(((current.revenue - previous.revenue) / previous.revenue) * 1000) / 10 : null;

  return {
    dataTo,
    current,
    previous,
    revenueChangePct,
    byMarketplace: [...markets.entries()].map(([marketplace, v]) => ({ marketplace, ...v })).sort((a, b) => b.current.revenue - a.current.revenue),
    topSkus: [...skus.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 10),
    weekly: [...weeks.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-12)
      .map(([weekStart, v]) => ({ weekStart, ...v })),
  };
}

/** Share of sold units that came back or were cancelled, in percent (one decimal), or null with no sales. */
export function ratePct(part: number, units: number) {
  if (units <= 0) return null;
  return Math.round((part / units) * 1000) / 10;
}

export type StockRow = {
  upload_id: string;
  source: string;
  location: string | null;
  sku: string;
  name: string | null;
  available: number;
  inbound: number;
  unsellable: number;
};

export type StockUpload = { id: string; source: string; as_of: string | null; created_at: string };

export type StockSummary = {
  asOf: string | null;
  sources: string[];
  skuCount: number;
  available: number;
  inbound: number;
  unsellable: number;
  outOfStock: string[];
  bySku: { sku: string; name: string | null; available: number; inbound: number; unsellable: number; daysOfCover: number | null }[];
};

/**
 * Current stock: the newest stock upload of each source (Amazon, Flipkart,
 * warehouse...), added up by SKU. Days of cover uses units sold in the last
 * 30 days when they are known.
 */
export function summariseStock(uploads: StockUpload[], rows: StockRow[], unitsLast30BySku: Map<string, number> = new Map()): StockSummary {
  const newest = new Map<string, StockUpload>();
  for (const u of uploads) {
    const key = u.source;
    const cur = newest.get(key);
    const stamp = (x: StockUpload) => `${x.as_of ?? ""}|${x.created_at}`;
    if (!cur || stamp(u) > stamp(cur)) newest.set(key, u);
  }
  const keep = new Set([...newest.values()].map((u) => u.id));
  const bySku = new Map<string, { sku: string; name: string | null; available: number; inbound: number; unsellable: number }>();
  for (const r of rows) {
    if (!keep.has(r.upload_id)) continue;
    const key = r.sku.trim().toUpperCase();
    const s = bySku.get(key) ?? { sku: r.sku, name: r.name, available: 0, inbound: 0, unsellable: 0 };
    s.available += r.available;
    s.inbound += r.inbound;
    s.unsellable += r.unsellable;
    s.name ??= r.name;
    bySku.set(key, s);
  }
  const list = [...bySku.values()].map((s) => {
    const sold = unitsLast30BySku.get(s.sku.trim().toUpperCase()) ?? 0;
    return { ...s, daysOfCover: sold > 0 ? Math.round((s.available / sold) * 30) : null };
  });
  list.sort((a, b) => (a.daysOfCover ?? Infinity) - (b.daysOfCover ?? Infinity) || a.sku.localeCompare(b.sku));
  const asOf = [...newest.values()].reduce<string | null>((max, u) => {
    const d = u.as_of ?? u.created_at.slice(0, 10);
    return max === null || d > max ? d : max;
  }, null);
  return {
    asOf,
    sources: [...newest.keys()].sort(),
    skuCount: list.length,
    available: list.reduce((n, s) => n + s.available, 0),
    inbound: list.reduce((n, s) => n + s.inbound, 0),
    unsellable: list.reduce((n, s) => n + s.unsellable, 0),
    outOfStock: list.filter((s) => s.available <= 0).map((s) => s.sku),
    bySku: list,
  };
}

/** Listing optimisation progress: how many catalogue SKUs have approved, draft or no new listing copy. */
export function listingProgress(skus: string[], listings: { sku: string; status: string }[]) {
  const best = new Map<string, "approved" | "draft">();
  for (const l of listings) {
    const key = l.sku.trim().toUpperCase();
    if (l.status === "approved") best.set(key, "approved");
    else if (!best.has(key)) best.set(key, "draft");
  }
  const all = new Set([...skus.map((s) => s.trim().toUpperCase()), ...best.keys()]);
  let approved = 0;
  let draft = 0;
  for (const s of all) {
    const v = best.get(s);
    if (v === "approved") approved += 1;
    else if (v === "draft") draft += 1;
  }
  const total = all.size;
  return { total, approved, draft, notStarted: total - approved - draft, pct: total ? Math.round((approved / total) * 100) : 0 };
}

export const REQUEST_CATEGORIES = [
  { value: "listing", label: "Listings and content" },
  { value: "pricing", label: "Pricing" },
  { value: "inventory", label: "Stock and fulfilment" },
  { value: "ads", label: "Advertising" },
  { value: "creative", label: "Photos and creatives" },
  { value: "report", label: "Reports" },
  { value: "other", label: "Something else" },
] as const;

export const FILE_CATEGORIES = [
  { value: "sku_master", label: "SKU master sheet" },
  { value: "marketplace_report", label: "Marketplace report" },
  { value: "catalogue", label: "Catalogue or price list" },
  { value: "brand_assets", label: "Logos, photos, brand guide" },
  { value: "legal", label: "GST, trademark or other legal" },
  { value: "report", label: "Report" },
  { value: "other", label: "Other" },
] as const;

export const APPROVAL_KINDS = [
  { value: "listing_content", label: "Listing content" },
  { value: "report", label: "Report" },
  { value: "creative", label: "Creative" },
  { value: "pricing", label: "Pricing change" },
  { value: "plan", label: "Plan or proposal" },
  { value: "other", label: "Other" },
] as const;

export const SERVICES = [
  { value: "onboarding", label: "Onboarding" },
  { value: "catalogue", label: "Catalogue" },
  { value: "listings", label: "Listings & content" },
  { value: "pricing", label: "Pricing" },
  { value: "inventory", label: "Inventory" },
  { value: "ads", label: "Ads" },
  { value: "creatives", label: "Creatives" },
  { value: "research", label: "Market research" },
  { value: "performance", label: "Marketplace performance" },
  { value: "reports", label: "Monthly reports" },
  { value: "account_management", label: "Account management" },
] as const;

export const labelOf = (list: readonly { value: string; label: string }[], value: string) => list.find((x) => x.value === value)?.label ?? value;

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/** A storage path for an uploaded file: <brand>/<random>/<safe name>. */
export function storagePathFor(brandId: string, fileName: string, random: string) {
  const dot = fileName.lastIndexOf(".");
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) : "";
  const base = (dot > 0 ? fileName.slice(0, dot) : fileName)
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${brandId}/${random}/${base || "file"}${ext ? `.${ext}` : ""}`;
}
