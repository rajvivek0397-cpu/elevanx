import type { Enums } from "@/types/database";

export const BRAND_CATEGORIES = [
  "Fashion & Apparel",
  "Footwear",
  "Beauty & Personal Care",
  "Health & Wellness",
  "Food & Beverages",
  "Home & Kitchen",
  "Home Decor & Furnishing",
  "Electronics & Accessories",
  "Jewellery & Accessories",
  "Baby & Kids",
  "Sports & Fitness",
  "Books & Stationery",
  "Pet Supplies",
  "Other",
] as const;

// ISO 3166-1 alpha-2. India first: ElevanX's primary market.
export const COUNTRIES = [
  { code: "IN", name: "India" },
  { code: "AE", name: "United Arab Emirates" },
  { code: "SA", name: "Saudi Arabia" },
  { code: "US", name: "United States" },
  { code: "GB", name: "United Kingdom" },
  { code: "CA", name: "Canada" },
  { code: "AU", name: "Australia" },
  { code: "SG", name: "Singapore" },
  { code: "MY", name: "Malaysia" },
  { code: "NP", name: "Nepal" },
  { code: "BD", name: "Bangladesh" },
  { code: "LK", name: "Sri Lanka" },
] as const;

export const COUNTRY_CODES = COUNTRIES.map((c) => c.code) as [string, ...string[]];

export function countryName(code: string) {
  return COUNTRIES.find((c) => c.code === code)?.name ?? code;
}

export const ONBOARDING_STATUSES: { value: Enums<"onboarding_status">; label: string }[] = [
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "completed", label: "Onboarded" },
  { value: "on_hold", label: "On hold" },
];

export function onboardingLabel(status: Enums<"onboarding_status">) {
  return ONBOARDING_STATUSES.find((s) => s.value === status)?.label ?? status;
}

export const PENDING_ONBOARDING: Enums<"onboarding_status">[] = ["not_started", "in_progress"];

export const AUDIT_STATUS_LABELS: Record<Enums<"audit_job_status">, string> = {
  queued: "Queued",
  running: "Running",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
};

export const TASK_STATUS_LABELS: Record<Enums<"task_status">, string> = {
  open: "Open",
  in_progress: "In progress",
  done: "Done",
};

export const PRODUCTS_PAGE_SIZE = 25;
export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024;

/** Roles allowed to delete a brand. Matches the "owners and admins delete brands" RLS policy. */
export function canDeleteBrands(role: Enums<"org_role">) {
  return role === "owner" || role === "admin";
}

// Product Intelligence: the plan targets 100–250 SKUs per brand; allow headroom.
export const MAX_INTELLIGENCE_ROWS = 500;
export const MAX_INTELLIGENCE_FILE_BYTES = 5 * 1024 * 1024;
/** SKUs sent to Claude per request in the categorisation step. */
export const INTELLIGENCE_AI_BATCH_SIZE = 20;

// Listing & Content: SKUs written per Claude request. Each listing is long, so keep batches small.
export const LISTING_AI_BATCH_SIZE = 5;
