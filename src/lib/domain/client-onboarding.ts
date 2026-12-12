// Client Onboarding agent: the checklist of what ElevanX needs from a new
// brand, worked out in plain code from data that already lives in the other
// agents' tables (SKU sheet, photos, marketplace reports, unit costs, stock
// reports) plus the onboarding profile and marketplace accounts. Nothing is
// copied: each item links to the page where that data is uploaded.

import { RESEARCH_MARKETPLACE_LABELS, RESEARCH_MARKETPLACES, type ResearchMarketplace } from "./market-research";

export const BUSINESS_TYPES = ["manufacturer", "brand_owner", "trader", "reseller", "other"] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];
export const BUSINESS_TYPE_LABELS: Record<BusinessType, string> = {
  manufacturer: "Manufacturer (makes its own products)",
  brand_owner: "Brand owner (products made by a contract manufacturer)",
  trader: "Trader / importer",
  reseller: "Reseller of other brands",
  other: "Other",
};

export const TRADEMARK_STATUSES = ["registered", "applied", "none", "unknown"] as const;
export type TrademarkStatus = (typeof TRADEMARK_STATUSES)[number];
export const TRADEMARK_LABELS: Record<TrademarkStatus, string> = {
  registered: "Registered",
  applied: "Applied for",
  none: "No trademark",
  unknown: "Not sure",
};

export const FULFILMENT_OPTIONS = ["own_warehouse", "marketplace", "third_party", "not_decided"] as const;
export type Fulfilment = (typeof FULFILMENT_OPTIONS)[number];
export const FULFILMENT_LABELS: Record<Fulfilment, string> = {
  own_warehouse: "Own warehouse",
  marketplace: "Marketplace warehouses (Amazon FBA, Flipkart Smart)",
  third_party: "Third-party warehouse (3PL)",
  not_decided: "Not decided yet",
};

export const ACCOUNT_STATUSES = ["live", "registered", "applied", "not_started"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];
export const ACCOUNT_STATUS_LABELS: Record<AccountStatus, string> = {
  live: "Selling (live)",
  registered: "Registered, not selling yet",
  applied: "Applied, waiting for approval",
  not_started: "Not registered yet",
};

export const TEAM_ACCESS = ["none", "requested", "granted"] as const;
export type TeamAccess = (typeof TEAM_ACCESS)[number];
export const TEAM_ACCESS_LABELS: Record<TeamAccess, string> = {
  none: "Not asked yet",
  requested: "Asked the brand",
  granted: "ElevanX added as a user",
};

export const ONBOARDING_MARKETPLACES = RESEARCH_MARKETPLACES;
export type OnboardingMarketplace = ResearchMarketplace;
export const MARKETPLACE_LABELS = RESEARCH_MARKETPLACE_LABELS;

/** Words that mean someone is about to type a login secret. Refused everywhere. */
export const SECRET_PATTERN = /pass\s*word|passwd|\bpwd\b|\botp\b|secret/i;

/** Checklist items the team may mark "not needed" (company details and the workspace are always needed). */
export const SKIPPABLE_ITEMS = ["sku_master", "photos", "descriptions", "accounts", "reports", "pricing", "inventory"] as const;
export type SkippableItem = (typeof SKIPPABLE_ITEMS)[number];
export type ChecklistKey = "company" | SkippableItem | "workspace";

export type ItemStatus = "done" | "partial" | "missing" | "not_needed";

export type ChecklistItem = {
  key: ChecklistKey;
  title: string;
  status: ItemStatus;
  /** What we have, in one short line with the numbers. */
  detail: string;
  /** What is still missing, for the client request and the task list. */
  missing: string[];
  /** Where the team adds this data in ElevanX. */
  href: string;
  linkLabel: string;
  /** Which agents use it. */
  usedBy: string;
  skippable: boolean;
};

export type OnboardingContact = { role: string; name: string; email: string | null; phone: string | null };

export type OnboardingProfile = {
  legal_name: string | null;
  business_type: BusinessType | null;
  gstin: string | null;
  registered_address: string | null;
  trademark_status: TrademarkStatus | null;
  trademark_number: string | null;
  brand_story: string | null;
  target_customer: string | null;
  usp: string | null;
  fulfilment: Fulfilment | null;
  warehouse_city: string | null;
  contacts: OnboardingContact[];
  not_needed: SkippableItem[];
  workspace_created_at: string | null;
};

export const EMPTY_PROFILE: OnboardingProfile = {
  legal_name: null,
  business_type: null,
  gstin: null,
  registered_address: null,
  trademark_status: null,
  trademark_number: null,
  brand_story: null,
  target_customer: null,
  usp: null,
  fulfilment: null,
  warehouse_city: null,
  contacts: [],
  not_needed: [],
  workspace_created_at: null,
};

export type MarketplaceAccount = {
  id: string;
  marketplace: OnboardingMarketplace;
  status: AccountStatus;
  seller_id: string | null;
  store_name: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  team_access: TeamAccess;
  notes: string | null;
};

/** Everything the checklist is worked out from. Counts come from the other agents' tables. */
export type OnboardingInputs = {
  brand: {
    id: string;
    name: string;
    category: string;
    website_url: string | null;
    contact_name: string | null;
    contact_email: string | null;
    contact_phone: string | null;
  };
  profile: OnboardingProfile;
  targetMarketplaces: OnboardingMarketplace[];
  accounts: MarketplaceAccount[];
  /** Latest analysed SKU sheet (Product Intelligence), if any. */
  skuSheet: { fileName: string; skuCount: number; withDescription: number; withBullets: number; withPrice: number; uploadedAt: string } | null;
  catalogueSkus: number;
  /** SKUs with at least one product photo (Creative Intelligence). */
  skusWithPhotos: number;
  photoCount: number;
  /** Marketplace report uploads (Brand audits → Marketplace reports). */
  reports: { listings: number; sales: number };
  /** SKUs with a unit cost (Pricing). */
  skusWithCost: number;
  /** Stock reports (Inventory). */
  stockUploads: number;
  salesUploads: number;
};

const pct = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** Marketplaces where a seller account is expected (own website and "other" don't need a seller ID). */
export function accountMarketplaces(targets: OnboardingMarketplace[]) {
  return targets.filter((m) => m !== "other");
}

export function buildChecklist(input: OnboardingInputs): ChecklistItem[] {
  const { brand, profile, accounts, skuSheet } = input;
  const skipped = new Set(profile.not_needed);
  const items: ChecklistItem[] = [];
  const brandHref = `/client-onboarding/${brand.id}`;

  // 1. Company and brand details
  {
    const missing: string[] = [];
    if (!profile.legal_name) missing.push("Registered company name");
    if (!profile.business_type) missing.push("Type of business");
    if (!profile.gstin) missing.push("GST number (GSTIN)");
    if (!profile.trademark_status) missing.push("Trademark status");
    if (!profile.brand_story) missing.push("Short brand story");
    if (!profile.target_customer) missing.push("Target customer");
    if (!brand.contact_name || !(brand.contact_email || brand.contact_phone)) missing.push("Main contact person with email or phone");
    if (!input.targetMarketplaces.length) missing.push("Marketplaces to sell on");
    const total = 8;
    const have = total - missing.length;
    items.push({
      key: "company",
      title: "Company and brand details",
      status: missing.length === 0 ? "done" : have >= 3 ? "partial" : "missing",
      detail: missing.length === 0 ? "All company and brand details are in." : `${have} of ${total} details in.`,
      missing,
      href: `${brandHref}#company`,
      linkLabel: "Fill in details",
      usedBy: "Every agent, the launch readiness audit and the client report",
      skippable: false,
    });
  }

  // 2. SKU master
  {
    const has = skuSheet !== null;
    items.push({
      key: "sku_master",
      title: "SKU master sheet (Excel or CSV)",
      status: has ? "done" : input.catalogueSkus > 0 ? "partial" : "missing",
      detail: has
        ? `${skuSheet.fileName}: ${plural(skuSheet.skuCount, "SKU")} analysed.`
        : input.catalogueSkus > 0
          ? `${plural(input.catalogueSkus, "SKU")} in the product catalogue, but no SKU sheet analysed yet.`
          : "No SKU sheet yet.",
      missing: has ? [] : ["SKU master sheet with SKU, product name, MRP, selling price, HSN, GST rate, size, weight and barcode for every product"],
      href: `/intelligence/new?brand=${brand.id}`,
      linkLabel: "Upload SKU sheet",
      usedBy: "Product intelligence, listings, pricing, creatives",
      skippable: true,
    });
  }

  // 3. Product photos
  {
    const of = skuSheet?.skuCount ?? input.catalogueSkus;
    const done = input.skusWithPhotos > 0 && (of === 0 || input.skusWithPhotos >= of);
    items.push({
      key: "photos",
      title: "Product photographs",
      status: done ? "done" : input.skusWithPhotos > 0 ? "partial" : "missing",
      detail:
        input.skusWithPhotos > 0
          ? `${plural(input.photoCount, "photo")} for ${plural(input.skusWithPhotos, "SKU")}${of ? ` of ${of.toLocaleString("en-IN")} (${pct(input.skusWithPhotos, of)}%)` : ""}.`
          : "No product photos yet.",
      missing: done
        ? []
        : [
            input.skusWithPhotos > 0 && of > input.skusWithPhotos
              ? `Product photos for the other ${(of - input.skusWithPhotos).toLocaleString("en-IN")} SKUs`
              : "Product photos for every SKU: a main photo on a plain white background plus side, back, detail and in-use shots, named by SKU (e.g. SKU123-1.jpg)",
          ],
      href: `/creatives/${brand.id}`,
      linkLabel: "Upload photos",
      usedBy: "Creative intelligence, listings, brand audit",
      skippable: true,
    });
  }

  // 4. Product descriptions (read from the SKU sheet)
  {
    let status: ItemStatus = "missing";
    let detail = "Needs the SKU sheet first.";
    const missing: string[] = [];
    if (skuSheet) {
      const n = skuSheet.skuCount;
      const withText = Math.min(skuSheet.withDescription, skuSheet.withBullets);
      status = withText >= n ? "done" : skuSheet.withDescription > 0 || skuSheet.withBullets > 0 ? "partial" : "missing";
      detail = `${skuSheet.withDescription.toLocaleString("en-IN")} of ${n.toLocaleString("en-IN")} SKUs have a description, ${skuSheet.withBullets.toLocaleString("en-IN")} have bullet points.`;
      if (status !== "done") missing.push("Product descriptions and key features (bullet points) for each SKU, as columns in the SKU sheet");
    } else {
      missing.push("Product descriptions and key features for each SKU (can be columns in the SKU sheet)");
    }
    items.push({
      key: "descriptions",
      title: "Product descriptions and features",
      status,
      detail,
      missing,
      href: `/intelligence/new?brand=${brand.id}`,
      linkLabel: skuSheet ? "Upload updated sheet" : "Upload SKU sheet",
      usedBy: "Listings & content, product intelligence",
      skippable: true,
    });
  }

  // 5. Marketplace accounts
  {
    const wanted = accountMarketplaces(input.targetMarketplaces);
    const byMarket = new Map(accounts.map((a) => [a.marketplace, a]));
    const missing: string[] = [];
    let complete = 0;
    for (const m of wanted) {
      const a = byMarket.get(m);
      const label = MARKETPLACE_LABELS[m];
      if (!a) {
        missing.push(`${label}: is there a seller account? If yes, the seller or store ID and who manages it`);
        continue;
      }
      const needsId = a.status === "live" || a.status === "registered";
      if (needsId && !a.seller_id) missing.push(`${label}: seller or store ID`);
      else if (needsId && a.team_access !== "granted") missing.push(`${label}: add the ElevanX team as a user on the account (no password needed)`);
      else complete++;
    }
    const status: ItemStatus = !wanted.length ? (accounts.length ? "done" : "missing") : complete === wanted.length ? "done" : accounts.length ? "partial" : "missing";
    items.push({
      key: "accounts",
      title: "Marketplace account details",
      status,
      detail: wanted.length
        ? `${complete} of ${wanted.length} target marketplaces complete${accounts.length ? `; ${accounts.filter((a) => a.status === "live").length} live` : ""}.`
        : "Pick the marketplaces to sell on first.",
      missing: wanted.length ? missing : ["Which marketplaces the brand sells on or wants to sell on"],
      href: `${brandHref}#accounts`,
      linkLabel: "Add accounts",
      usedBy: "Marketplace performance, ads, inventory, brand audit",
      skippable: true,
    });
  }

  // 6. Marketplace reports (only useful once the brand sells)
  {
    const total = input.reports.listings + input.reports.sales;
    items.push({
      key: "reports",
      title: "Marketplace reports",
      status: input.reports.listings > 0 && input.reports.sales > 0 ? "done" : total > 0 ? "partial" : "missing",
      detail: total ? `${plural(input.reports.listings, "listings report")}, ${plural(input.reports.sales, "sales report")}.` : "No marketplace reports yet.",
      missing:
        input.reports.listings > 0 && input.reports.sales > 0
          ? []
          : [
              ...(input.reports.listings ? [] : ["Active listings report from Amazon Seller Central and the listings export from Flipkart Seller Hub"]),
              ...(input.reports.sales ? [] : ["Last 90 days of orders or the Business Report (sales and traffic) from each marketplace"]),
            ],
      href: `/audits/marketplace/${brand.id}`,
      linkLabel: "Upload reports",
      usedBy: "Brand audit sales leakage, marketplace performance",
      skippable: true,
    });
  }

  // 7. Pricing and margins
  {
    const of = skuSheet?.skuCount ?? input.catalogueSkus;
    const done = input.skusWithCost > 0 && (of === 0 || input.skusWithCost >= of);
    items.push({
      key: "pricing",
      title: "Pricing, costs and margins",
      status: done ? "done" : input.skusWithCost > 0 ? "partial" : "missing",
      detail:
        input.skusWithCost > 0
          ? `Unit costs for ${plural(input.skusWithCost, "SKU")}${of ? ` of ${of.toLocaleString("en-IN")}` : ""}${skuSheet ? `; ${skuSheet.withPrice.toLocaleString("en-IN")} SKUs have MRP and selling price` : ""}.`
          : "No unit costs yet.",
      missing: done ? [] : ["Unit cost (landed cost before GST), packaging cost and target margin per SKU"],
      href: `/pricing`,
      linkLabel: "Add costs",
      usedBy: "Pricing & market intelligence, launch readiness",
      skippable: true,
    });
  }

  // 8. Inventory
  {
    items.push({
      key: "inventory",
      title: "Inventory and sales history",
      status: input.stockUploads > 0 && input.salesUploads > 0 ? "done" : input.stockUploads + input.salesUploads > 0 ? "partial" : "missing",
      detail:
        input.stockUploads + input.salesUploads > 0
          ? `${plural(input.stockUploads, "stock report")}, ${plural(input.salesUploads, "sales history file")}.`
          : "No stock report yet.",
      missing: [
        ...(input.stockUploads ? [] : ["Current stock per SKU and where it is kept (own warehouse, Amazon FBA, Flipkart)"]),
        ...(input.salesUploads ? [] : ["Sales per SKU for the last 3 months, from any channel"]),
      ],
      href: `/inventory/${brand.id}`,
      linkLabel: "Upload stock",
      usedBy: "Inventory & warehouse",
      skippable: true,
    });
  }

  for (const item of items) {
    if (item.skippable && skipped.has(item.key as SkippableItem)) {
      item.status = "not_needed";
      item.missing = [];
    }
  }

  // 9. Workspace
  items.push({
    key: "workspace",
    title: "Brand workspace set up",
    status: profile.workspace_created_at ? "done" : "missing",
    detail: profile.workspace_created_at
      ? "Onboarding tasks added and the brand's marketplaces saved for the other agents."
      : "Not set up yet: press Set up workspace.",
    missing: [],
    href: `${brandHref}#workspace`,
    linkLabel: "Set up",
    usedBy: "The whole ElevanX team",
    skippable: false,
  });

  return items;
}

/** 0–100: done items count fully, partial half; "not needed" items are left out. */
export function onboardingProgress(items: ChecklistItem[]) {
  const counted = items.filter((i) => i.status !== "not_needed");
  if (!counted.length) return 100;
  const score = counted.reduce((s, i) => s + (i.status === "done" ? 1 : i.status === "partial" ? 0.5 : 0), 0);
  return Math.round((score / counted.length) * 100);
}

/** Everything still to collect from the client, as one flat list. */
export function outstandingRequests(items: ChecklistItem[]) {
  return items.filter((i) => i.status === "missing" || i.status === "partial").flatMap((i) => i.missing.map((m) => ({ item: i.title, request: m })));
}

export const TASK_PREFIX = "Onboarding: ";

/** Task titles for the brand workspace: one per item still open. Max 200 characters (tasks table limit). */
export function onboardingTaskTitles(items: ChecklistItem[]) {
  return items
    .filter((i) => i.key !== "workspace" && (i.status === "missing" || i.status === "partial"))
    .map((i) => {
      const t = /^[A-Z][a-z]/.test(i.title) ? i.title.charAt(0).toLowerCase() + i.title.slice(1) : i.title;
      return `${TASK_PREFIX}${i.status === "partial" ? "finish" : "collect"} ${t}`.slice(0, 200);
    });
}

/** True when a free-text value looks like a password, OTP or secret. */
export function looksLikeSecret(value: string | null | undefined) {
  return Boolean(value && SECRET_PATTERN.test(value));
}
