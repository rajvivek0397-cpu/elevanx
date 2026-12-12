// Data uploads hub: one list per brand of every file ElevanX can use, which
// agents read it and where it is uploaded. Nothing is uploaded here: each row
// links to the one page that already handles that file, so a file is uploaded
// once and every agent that needs it reads the same data.

export const AGENT_KEYS = [
  "intelligence",
  "listings",
  "pricing",
  "creatives",
  "research",
  "audits",
  "performance",
  "returns",
  "inventory",
  "ads",
] as const;
export type AgentKey = (typeof AGENT_KEYS)[number];

export const AGENT_LABELS: Record<AgentKey, string> = {
  intelligence: "Product intelligence",
  listings: "Listings & content",
  pricing: "Pricing & market",
  creatives: "Creative intelligence",
  research: "Market research",
  audits: "Brand audit",
  performance: "Marketplace performance",
  returns: "Returns & RTO",
  inventory: "Inventory & warehouse",
  ads: "Ads & performance",
};

export const isAgentKey = (v: unknown): v is AgentKey => typeof v === "string" && (AGENT_KEYS as readonly string[]).includes(v);

export const SOURCE_KEYS = [
  "sku_sheet",
  "photos",
  "costs",
  "competitor_prices",
  "mp_listings",
  "mp_sales",
  "mp_returns",
  "stock",
  "sales_history",
  "ads",
  "research_competitors",
  "research_keywords",
  "catalogue",
] as const;
export type SourceKey = (typeof SOURCE_KEYS)[number];

export type SourceGroup = "product" | "marketplace" | "agent";
export const GROUP_LABELS: Record<SourceGroup, { title: string; description: string }> = {
  product: {
    title: "Product data",
    description: "The brand's own product details. Upload the SKU sheet first: listings and pricing are built from it.",
  },
  marketplace: {
    title: "Marketplace reports (upload once, used by several agents)",
    description:
      "Downloaded from Amazon Seller Central and Flipkart Seller Hub. All of them go in one place, Brand audits → Marketplace reports, and the audit, Marketplace performance and Returns & RTO all read them from there.",
  },
  agent: {
    title: "Files for one agent",
    description: "These are only used by one agent, so they are uploaded on that agent's page for the brand.",
  },
};

export type SourceDef = {
  key: SourceKey;
  group: SourceGroup;
  title: string;
  /** Which file, and where the brand gets it, in plain words. */
  file: string;
  usedBy: AgentKey[];
  /** Nice to have: no agent stops working without it. */
  optional?: boolean;
};

export const SOURCES: SourceDef[] = [
  {
    key: "sku_sheet",
    group: "product",
    title: "SKU sheet",
    file: "Excel or CSV with one row per product: SKU, name, MRP, selling price, HSN, GST, size, weight, description and bullet points.",
    usedBy: ["intelligence", "listings", "pricing", "creatives"],
  },
  {
    key: "photos",
    group: "product",
    title: "Product photos",
    file: "JPG or PNG per SKU, named by SKU (e.g. SKU123-1.jpg), or image links in the SKU sheet.",
    usedBy: ["creatives"],
  },
  {
    key: "costs",
    group: "product",
    title: "Unit costs",
    file: "Sheet with SKU and unit cost (plus packaging cost if known). Uploaded on the brand's pricing page.",
    usedBy: ["pricing"],
  },
  {
    key: "competitor_prices",
    group: "product",
    title: "Competitor prices",
    file: "Same pricing sheet, with competitor name and price per SKU. Can be typed in instead.",
    usedBy: ["pricing", "research"],
    optional: true,
  },
  {
    key: "mp_listings",
    group: "marketplace",
    title: "Listings report",
    file: "Amazon: Inventory → Inventory reports → All listings report. Flipkart: Listings → Download listings.",
    usedBy: ["audits"],
  },
  {
    key: "mp_sales",
    group: "marketplace",
    title: "Orders or business report",
    file: "Amazon: Business Reports (sales and traffic) or the orders report. Flipkart: Orders report. Last 90 days, with order IDs for Returns & RTO.",
    usedBy: ["audits", "performance", "returns"],
  },
  {
    key: "mp_returns",
    group: "marketplace",
    title: "Returns report",
    file: "Amazon: Reports → Fulfilment → Customer returns (or the returns report). Flipkart: Returns report.",
    usedBy: ["returns", "performance"],
  },
  {
    key: "stock",
    group: "agent",
    title: "Stock report",
    file: "Amazon FBA inventory report, Flipkart stock report, or your own warehouse stock sheet.",
    usedBy: ["inventory"],
  },
  {
    key: "sales_history",
    group: "agent",
    title: "Sales history",
    file: "Units sold per SKU for the last 3 months, from any channel.",
    usedBy: ["inventory"],
  },
  {
    key: "ads",
    group: "agent",
    title: "Ad reports",
    file: "Amazon Ads: campaign, advertised product or search term report. Flipkart Ads: FSN report.",
    usedBy: ["ads"],
  },
  {
    key: "research_competitors",
    group: "agent",
    title: "Competitor listings",
    file: "Export from Helium 10, Jungle Scout or the filled-in template.",
    usedBy: ["research"],
    optional: true,
  },
  {
    key: "research_keywords",
    group: "agent",
    title: "Search terms",
    file: "Brand Analytics, Helium 10 keywords or the ad search term report.",
    usedBy: ["research"],
    optional: true,
  },
  {
    key: "catalogue",
    group: "agent",
    title: "Product catalogue",
    file: "CSV of SKUs with MRP and selling price, for the advanced brand audit price checks.",
    usedBy: ["audits"],
    optional: true,
  },
];

/** What each agent page needs, for the "Upload data" buttons and the table at the top of the hub. */
export const AGENT_NEEDS: Record<AgentKey, SourceKey[]> = Object.fromEntries(
  AGENT_KEYS.map((a) => [a, SOURCES.filter((s) => s.usedBy.includes(a)).map((s) => s.key)]),
) as Record<AgentKey, SourceKey[]>;

/** One source's numbers, read from the agents' own tables. `null` = that agent's database update hasn't been run. */
export type SourceCount = { files: number; lastAt: string | null; detail?: string } | null;
export type DataCounts = Record<SourceKey, SourceCount>;

export type SourceStatus = "ready" | "missing" | "needs_sku_sheet" | "setup_needed";

export type SourceRow = SourceDef & {
  status: SourceStatus;
  detail: string;
  lastAt: string | null;
  href: string;
  linkLabel: string;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** Where each file is uploaded for a brand. Pricing lives under the latest SKU sheet analysis. */
export function uploadHref(key: SourceKey, brandId: string, latestRunId: string | null): string {
  switch (key) {
    case "sku_sheet":
      return `/intelligence/new?brand=${brandId}`;
    case "photos":
      return `/creatives/${brandId}`;
    case "costs":
    case "competitor_prices":
      return latestRunId ? `/pricing/${latestRunId}#upload` : `/intelligence/new?brand=${brandId}`;
    case "mp_listings":
    case "mp_sales":
    case "mp_returns":
      return `/audits/marketplace/${brandId}#upload`;
    case "stock":
    case "sales_history":
      return `/inventory/${brandId}#upload`;
    case "ads":
      return `/ads/${brandId}#upload`;
    case "research_competitors":
    case "research_keywords":
      return `/research/${brandId}#upload`;
    case "catalogue":
      return `/products/import?brand=${brandId}`;
  }
}

const NOUNS: Record<SourceKey, [string, string?]> = {
  sku_sheet: ["SKU sheet"],
  photos: ["photo"],
  costs: ["SKU with a cost", "SKUs with a cost"],
  competitor_prices: ["competitor price"],
  mp_listings: ["listings report"],
  mp_sales: ["sales report"],
  mp_returns: ["returns report"],
  stock: ["stock report"],
  sales_history: ["sales history file"],
  ads: ["ad report"],
  research_competitors: ["competitor file"],
  research_keywords: ["search term file"],
  catalogue: ["catalogue import"],
};

export function buildSourceRows(brandId: string, counts: DataCounts, latestRunId: string | null): SourceRow[] {
  return SOURCES.map((def) => {
    const c = counts[def.key];
    const needsRun = (def.key === "costs" || def.key === "competitor_prices") && !latestRunId;
    let status: SourceStatus;
    let detail: string;
    if (c === null) {
      status = "setup_needed";
      detail = "This agent's database update hasn't been run yet.";
    } else if (c.files > 0) {
      status = "ready";
      const [one, many] = NOUNS[def.key];
      detail = c.detail ?? plural(c.files, one, many);
    } else if (needsRun) {
      status = "needs_sku_sheet";
      detail = "Upload the SKU sheet first. Costs are added on the pricing page it creates.";
    } else {
      status = "missing";
      detail = "Nothing uploaded yet.";
    }
    return {
      ...def,
      status,
      detail,
      lastAt: c?.lastAt ?? null,
      href: uploadHref(def.key, brandId, latestRunId),
      linkLabel: needsRun ? "Upload SKU sheet" : status === "ready" ? "Add or replace" : "Upload",
    };
  });
}

/** Required sources that are in, out of all required ones (optional sources don't count). */
export function readiness(rows: SourceRow[]) {
  const required = rows.filter((r) => !r.optional);
  return { ready: required.filter((r) => r.status === "ready").length, total: required.length };
}

/** Per agent: how many of the files it needs are in, for the summary at the top of the hub. */
export function agentReadiness(rows: SourceRow[]) {
  const byKey = new Map(rows.map((r) => [r.key, r]));
  return AGENT_KEYS.map((agent) => {
    const needs = AGENT_NEEDS[agent].map((k) => byKey.get(k)!).filter((r) => !r.optional);
    const ready = needs.filter((r) => r.status === "ready").length;
    return { agent, label: AGENT_LABELS[agent], ready, total: needs.length, missing: needs.filter((r) => r.status !== "ready").map((r) => r.title) };
  });
}
