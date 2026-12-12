// Sales agent: pure helpers for the prospect pipeline. No network or
// database access here, so every function is unit-testable.

import type { BadgeTone } from "@/components/ui/badge";

export const SALES_STAGES = ["new", "researched", "contacted", "replied", "meeting", "proposal", "won", "lost"] as const;
export type SalesStage = (typeof SALES_STAGES)[number];

export const SALES_STAGE_LABELS: Record<SalesStage, string> = {
  new: "New lead",
  researched: "Researched",
  contacted: "Contacted",
  replied: "Replied",
  meeting: "Meeting booked",
  proposal: "Proposal sent",
  won: "Won",
  lost: "Lost",
};

export const SALES_STAGE_TONES: Record<SalesStage, BadgeTone> = {
  new: "neutral",
  researched: "blue",
  contacted: "amber",
  replied: "orange",
  meeting: "orange",
  proposal: "navy",
  won: "green",
  lost: "red",
};

/** Stages where the prospect is still being worked on. */
export const OPEN_STAGES: SalesStage[] = ["new", "researched", "contacted", "replied", "meeting", "proposal"];

/** Stages that mean the prospect has answered, so automatic follow-ups stop. */
export const ANSWERED_STAGES: SalesStage[] = ["replied", "meeting", "proposal", "won", "lost"];

export const SALES_SOURCES = ["manual", "import", "ai_research"] as const;
export type SalesSource = (typeof SALES_SOURCES)[number];
export const SALES_SOURCE_LABELS: Record<SalesSource, string> = {
  manual: "Added by hand",
  import: "Imported file",
  ai_research: "Claude web research (estimate)",
};

export const ACTIVITY_KINDS = ["note", "call", "meeting", "email", "stage", "follow_up", "audit", "created"] as const;
export type SalesActivityKind = (typeof ACTIVITY_KINDS)[number];
/** Kinds the team can log by hand. */
export const MANUAL_ACTIVITY_KINDS = ["note", "call", "meeting"] as const;
export const ACTIVITY_KIND_LABELS: Record<SalesActivityKind, string> = {
  note: "Note",
  call: "Call",
  meeting: "Meeting",
  email: "Email",
  stage: "Stage",
  follow_up: "Follow-up",
  audit: "Audit",
  created: "Added",
};

// ---------------------------------------------------------------------------
// Online presence
// ---------------------------------------------------------------------------

export const PRESENCE_VERDICTS = ["no_website", "not_selling_online", "marketplaces_only", "own_store_only", "selling_online", "unreachable"] as const;
export type PresenceVerdict = (typeof PRESENCE_VERDICTS)[number];

export const PRESENCE_LABELS: Record<PresenceVerdict, string> = {
  no_website: "No website",
  not_selling_online: "Not selling online",
  marketplaces_only: "On marketplaces, no own store",
  own_store_only: "Own store, no marketplaces",
  selling_online: "Already selling online",
  unreachable: "Website could not be opened",
};

export const PRESENCE_TONES: Record<PresenceVerdict, BadgeTone> = {
  no_website: "green",
  not_selling_online: "green",
  marketplaces_only: "blue",
  own_store_only: "blue",
  selling_online: "neutral",
  unreachable: "amber",
};

/** How well the prospect fits ElevanX, from its online presence. */
export function presenceFit(verdict: PresenceVerdict): { label: string; tone: BadgeTone } {
  switch (verdict) {
    case "no_website":
    case "not_selling_online":
      return { label: "Strong fit", tone: "green" };
    case "marketplaces_only":
    case "own_store_only":
      return { label: "Good fit", tone: "blue" };
    case "selling_online":
      return { label: "Weaker fit", tone: "neutral" };
    default:
      return { label: "Check by hand", tone: "amber" };
  }
}

export type SalesPresence = {
  verdict: PresenceVerdict;
  checked_at: string;
  website_url: string | null;
  /** Shop signals on the website: add-to-cart buttons, product feed, products with prices. */
  has_online_store: boolean;
  products_with_price: number;
  public_product_feed: boolean;
  /** Marketplace sites the website links to (amazon.in, flipkart.com...). */
  marketplace_links: string[];
  social_links: string[];
  pages_checked: number;
  notes: string[];
};

/** The parts of the audit engine's site evidence the presence check reads. */
export type PresenceEvidence = {
  pages: { hasAddToCart: boolean; marketplaceLinks: string[]; socialLinks: string[] }[];
  websiteProducts: { price: number | null }[];
  shopifyCatalog: boolean;
  notes?: string[];
};

/** Works out whether a brand sells online from what was found on its website. */
export function measurePresence(websiteUrl: string | null, evidence: PresenceEvidence | null, now = new Date(), unreachableReason?: string): SalesPresence {
  const base = { checked_at: now.toISOString(), website_url: websiteUrl };
  if (!websiteUrl)
    return { ...base, verdict: "no_website", has_online_store: false, products_with_price: 0, public_product_feed: false, marketplace_links: [], social_links: [], pages_checked: 0, notes: ["No website address was given."] };
  if (!evidence)
    return {
      ...base,
      verdict: "unreachable",
      has_online_store: false,
      products_with_price: 0,
      public_product_feed: false,
      marketplace_links: [],
      social_links: [],
      pages_checked: 0,
      notes: [unreachableReason ?? "The website could not be opened."],
    };

  const marketplaces = [...new Set(evidence.pages.flatMap((p) => p.marketplaceLinks.map(cleanHost)))].sort();
  const socials = [...new Set(evidence.pages.flatMap((p) => p.socialLinks.map(cleanHost)))].sort();
  const priced = evidence.websiteProducts.filter((p) => p.price !== null && p.price > 0).length;
  const store = evidence.shopifyCatalog || evidence.pages.some((p) => p.hasAddToCart) || priced > 0;

  const verdict: PresenceVerdict = store && marketplaces.length ? "selling_online" : store ? "own_store_only" : marketplaces.length ? "marketplaces_only" : "not_selling_online";
  return {
    ...base,
    verdict,
    has_online_store: store,
    products_with_price: priced,
    public_product_feed: evidence.shopifyCatalog,
    marketplace_links: marketplaces,
    social_links: socials,
    pages_checked: evidence.pages.length,
    notes: [
      ...(evidence.notes ?? []),
      "Marketplaces are found from links on the website only. Use the search links to check Amazon and Flipkart yourself.",
    ],
  };
}

function cleanHost(h: string) {
  return h.toLowerCase().replace(/^www\./, "");
}

/** Search pages a person can open to check a brand on marketplaces. Nothing is fetched by ElevanX. */
export function marketplaceSearchLinks(companyName: string) {
  const q = encodeURIComponent(companyName.trim());
  return [
    { label: "Amazon.in", url: `https://www.amazon.in/s?k=${q}` },
    { label: "Flipkart", url: `https://www.flipkart.com/search?q=${q}` },
    { label: "Google", url: `https://www.google.com/search?q=${q}` },
  ];
}

// ---------------------------------------------------------------------------
// Dates and follow-ups
// ---------------------------------------------------------------------------

/** Today's date (YYYY-MM-DD) in India, where the team works. */
export function todayInIndia(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Adds whole days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Days to wait before each email: the first email, then follow-ups. */
export const DEFAULT_WAIT_DAYS = [0, 3, 5] as const;

export type FollowUpLabel = { text: string; tone: BadgeTone };

/** "Overdue by 2 days", "Due today", "In 3 days"... */
export function followUpLabel(dueOn: string | null, today: string): FollowUpLabel | null {
  if (!dueOn) return null;
  const d = daysBetween(today, dueOn);
  if (d < 0) return { text: `Overdue by ${-d} day${d === -1 ? "" : "s"}`, tone: "red" };
  if (d === 0) return { text: "Due today", tone: "orange" };
  if (d === 1) return { text: "Tomorrow", tone: "amber" };
  return { text: `In ${d} days`, tone: "neutral" };
}

type EmailForSchedule = { step: number; status: "draft" | "sent" | "skipped"; wait_days: number; sent_on: string | null };

/**
 * After an email is sent, works out when the next draft is due: the
 * date the last email went out plus the next email's waiting days.
 * Returns the step and date of the next draft, or null when none is left.
 */
export function nextFollowUp(emails: EmailForSchedule[], today: string): { step: number; due_on: string } | null {
  const sorted = [...emails].sort((a, b) => a.step - b.step);
  const next = sorted.find((e) => e.status === "draft");
  if (!next) return null;
  const lastSent = sorted.filter((e) => e.status === "sent" && e.sent_on && e.step < next.step).at(-1);
  if (!lastSent?.sent_on) return { step: next.step, due_on: today };
  return { step: next.step, due_on: addDays(lastSent.sent_on, Math.max(0, next.wait_days)) };
}

// ---------------------------------------------------------------------------
// Import from a CSV or Excel file
// ---------------------------------------------------------------------------

export type ProspectImportRow = {
  company_name: string;
  website_url: string | null;
  category: string | null;
  city: string | null;
  contact_name: string | null;
  contact_role: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  notes: string | null;
};

const COLUMN_ALIASES: Record<keyof ProspectImportRow, string[]> = {
  company_name: ["company", "company name", "brand", "brand name", "business", "business name", "name", "organisation", "organization"],
  website_url: ["website", "website url", "url", "site", "web", "domain", "homepage"],
  category: ["category", "industry", "segment", "product category", "products"],
  city: ["city", "location", "town", "state", "region"],
  contact_name: ["contact", "contact name", "contact person", "person", "owner", "founder", "full name"],
  contact_role: ["role", "title", "designation", "job title", "position"],
  contact_email: ["email", "e-mail", "email address", "contact email", "mail"],
  contact_phone: ["phone", "mobile", "phone number", "contact number", "whatsapp", "mobile number", "tel"],
  notes: ["notes", "note", "comments", "remarks", "description"],
};

const LIMITS: Record<keyof ProspectImportRow, number> = {
  company_name: 120,
  website_url: 300,
  category: 80,
  city: 80,
  contact_name: 120,
  contact_role: 120,
  contact_email: 254,
  contact_phone: 30,
  notes: 4000,
};

const headerKey = (v: unknown) =>
  String(v ?? "")
    .toLowerCase()
    .replace(/[_*:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const cell = (v: unknown) => {
  const s = String(v ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return s ? s : null;
};

/** Adds https:// to a bare domain; null when it isn't a web address. */
export function normalizeWebsite(raw: string | null): string | null {
  if (!raw) return null;
  const t = raw.trim();
  const withScheme = /^https?:\/\//i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname)) return null;
    return u.toString().slice(0, 300);
  } catch {
    return null;
  }
}

export const MAX_IMPORT_ROWS = 500;

/**
 * Reads prospects from a sheet's cells. The header row can be anywhere in
 * the first 10 rows and the columns in any order; only a company or brand
 * name column is required.
 */
export function parseProspectGrid(grid: unknown[][]): { rows: ProspectImportRow[]; skipped: number; error: string | null } {
  let headerIndex = -1;
  let map: Partial<Record<keyof ProspectImportRow, number>> = {};
  for (let i = 0; i < Math.min(grid.length, 10); i++) {
    const keys = (grid[i] ?? []).map(headerKey);
    const found: Partial<Record<keyof ProspectImportRow, number>> = {};
    for (const field of Object.keys(COLUMN_ALIASES) as (keyof ProspectImportRow)[]) {
      const idx = keys.findIndex((k) => COLUMN_ALIASES[field].includes(k));
      if (idx >= 0) found[field] = idx;
    }
    if (found.company_name !== undefined) {
      headerIndex = i;
      map = found;
      break;
    }
  }
  if (headerIndex < 0) return { rows: [], skipped: 0, error: 'No "Company" or "Brand" column was found. Add a header row with at least a Company column.' };

  const rows: ProspectImportRow[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const line of grid.slice(headerIndex + 1)) {
    const get = (f: keyof ProspectImportRow) => {
      const idx = map[f];
      const v = idx === undefined ? null : cell(line?.[idx]);
      return v ? v.slice(0, LIMITS[f]) : null;
    };
    const name = get("company_name");
    if (!name || name.length < 2) {
      if ((line ?? []).some((c) => cell(c))) skipped++;
      continue;
    }
    const key = name.toLowerCase();
    if (seen.has(key)) {
      skipped++;
      continue;
    }
    seen.add(key);
    const email = get("contact_email");
    rows.push({
      company_name: name,
      website_url: normalizeWebsite(get("website_url")),
      category: get("category"),
      city: get("city"),
      contact_name: get("contact_name"),
      contact_role: get("contact_role"),
      contact_email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
      contact_phone: get("contact_phone"),
      notes: get("notes"),
    });
    if (rows.length >= MAX_IMPORT_ROWS) break;
  }
  return { rows, skipped, error: rows.length ? null : "The file has a header row but no prospects under it." };
}

// ---------------------------------------------------------------------------
// What ElevanX offers, for Claude's emails
// ---------------------------------------------------------------------------

export const ELEVANX_OFFER = [
  "Launch on Amazon.in, Flipkart, Myntra, Nykaa, Meesho and quick commerce apps, including account setup and launch readiness checks",
  "Marketplace-ready listings: titles, bullet points, descriptions, keywords and A+ content written from the brand's own product data",
  "Product photo and creative review against marketplace image rules, with a shot list for the photographer",
  "Pricing after marketplace fees and GST, so every SKU makes a margin",
  "Inventory and FBA planning so best-sellers don't go out of stock",
  "Ads management (Amazon Sponsored Products, Flipkart Ads) with weekly performance reviews",
  "A free brand health audit of the website and online presence as a starting point",
];

// ---------------------------------------------------------------------------
// Turning a won prospect into a brand
// ---------------------------------------------------------------------------

const CATEGORY_HINTS: [RegExp, string][] = [
  [/shoe|footwear|sandal|sneaker|chappal/i, "Footwear"],
  [/jewel|gold|silver|ornament/i, "Jewellery & Accessories"],
  [/fashion|apparel|cloth|garment|saree|sari|kurta|textile|wear/i, "Fashion & Apparel"],
  [/beauty|cosmetic|skin|hair|personal care|soap|perfume/i, "Beauty & Personal Care"],
  [/health|wellness|ayurved|nutrition|supplement|herbal/i, "Health & Wellness"],
  [/food|snack|spice|masala|tea|coffee|beverage|sweet|pickle|grocery/i, "Food & Beverages"],
  [/decor|furnish|furniture|curtain|bedsheet|carpet|rug/i, "Home Decor & Furnishing"],
  [/kitchen|cookware|steel|utensil|appliance|home/i, "Home & Kitchen"],
  [/electronic|mobile|gadget|audio|charger|computer/i, "Electronics & Accessories"],
  [/baby|kid|toy|child/i, "Baby & Kids"],
  [/sport|fitness|gym|yoga/i, "Sports & Fitness"],
  [/book|stationery|paper|pen\b|notebook/i, "Books & Stationery"],
  [/pet|dog|cat\b/i, "Pet Supplies"],
];

/** Best guess at the brand category (from the list on the brand form) for a prospect's category text. */
export function guessBrandCategory(text: string | null): string {
  if (!text) return "Other";
  for (const [re, cat] of CATEGORY_HINTS) if (re.test(text)) return cat;
  return "Other";
}
