import { describe, expect, it } from "vitest";
import {
  buildChecklist,
  EMPTY_PROFILE,
  onboardingProgress,
  onboardingTaskTitles,
  outstandingRequests,
  type OnboardingInputs,
} from "@/lib/domain/client-onboarding";
import { marketplaceAccountSchema, onboardingProfileSchema } from "@/lib/validation/client-onboarding";

const BRAND_ID = "11111111-1111-4111-8111-111111111111";

const empty: OnboardingInputs = {
  brand: { id: BRAND_ID, name: "Steelnest (Sample)", category: "Home & Kitchen", website_url: null, contact_name: null, contact_email: null, contact_phone: null },
  profile: EMPTY_PROFILE,
  targetMarketplaces: [],
  accounts: [],
  skuSheet: null,
  catalogueSkus: 0,
  skusWithPhotos: 0,
  photoCount: 0,
  reports: { listings: 0, sales: 0 },
  skusWithCost: 0,
  stockUploads: 0,
  salesUploads: 0,
};

const full: OnboardingInputs = {
  brand: { ...empty.brand, contact_name: "Asha Rao", contact_email: "asha@steelnest.example" },
  profile: {
    ...EMPTY_PROFILE,
    legal_name: "Steelnest Homeware Pvt Ltd",
    business_type: "manufacturer",
    gstin: "27AAPFU0939F1ZV",
    trademark_status: "registered",
    brand_story: "Family steel makers since 1998.",
    target_customer: "Working families in metro cities",
    workspace_created_at: "2026-12-12T00:00:00Z",
  },
  targetMarketplaces: ["amazon", "flipkart", "own_website"],
  accounts: [
    { id: "a", marketplace: "amazon", status: "live", seller_id: "A1B2C3", store_name: null, contact_name: "Ravi", contact_email: null, contact_phone: null, team_access: "granted", notes: null },
    { id: "b", marketplace: "flipkart", status: "live", seller_id: "FK123", store_name: null, contact_name: "Ravi", contact_email: null, contact_phone: null, team_access: "granted", notes: null },
    { id: "c", marketplace: "own_website", status: "live", seller_id: "steelnest.example", store_name: null, contact_name: null, contact_email: null, contact_phone: null, team_access: "granted", notes: null },
  ],
  skuSheet: { fileName: "steelnest.xlsx", skuCount: 20, withDescription: 20, withBullets: 20, withPrice: 20, uploadedAt: "2026-12-11T00:00:00Z" },
  catalogueSkus: 20,
  skusWithPhotos: 20,
  photoCount: 80,
  reports: { listings: 2, sales: 2 },
  skusWithCost: 20,
  stockUploads: 1,
  salesUploads: 1,
};

describe("client onboarding checklist", () => {
  it("lists everything as missing for a brand that has just been added", () => {
    const items = buildChecklist(empty);
    expect(items.map((i) => i.key)).toEqual(["company", "sku_master", "photos", "descriptions", "accounts", "reports", "pricing", "inventory", "workspace"]);
    expect(items.every((i) => i.status === "missing")).toBe(true);
    expect(onboardingProgress(items)).toBe(0);
    expect(outstandingRequests(items).length).toBeGreaterThan(8);
  });

  it("is complete when every agent already has its data", () => {
    const items = buildChecklist(full);
    expect(items.filter((i) => i.status !== "done").map((i) => i.key)).toEqual([]);
    expect(onboardingProgress(items)).toBe(100);
    expect(outstandingRequests(items)).toEqual([]);
    expect(onboardingTaskTitles(items)).toEqual([]);
  });

  it("marks partial data and says exactly what is left", () => {
    const items = buildChecklist({
      ...full,
      skusWithPhotos: 12,
      skuSheet: { ...full.skuSheet!, withDescription: 5 },
      accounts: full.accounts.map((a) => (a.marketplace === "flipkart" ? { ...a, team_access: "requested" as const } : a)),
    });
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]));
    expect(byKey.photos.status).toBe("partial");
    expect(byKey.photos.missing[0]).toContain("other 8 SKUs");
    expect(byKey.descriptions.status).toBe("partial");
    expect(byKey.accounts.status).toBe("partial");
    expect(byKey.accounts.missing).toEqual(["Flipkart: add the ElevanX team as a user on the account (no password needed)"]);
    expect(onboardingTaskTitles(items)).toEqual([
      "Onboarding: finish product photographs",
      "Onboarding: finish product descriptions and features",
      "Onboarding: finish marketplace account details",
    ]);
  });

  it("leaves out items marked not needed", () => {
    const items = buildChecklist({ ...full, reports: { listings: 0, sales: 0 }, profile: { ...full.profile, not_needed: ["reports"] } });
    expect(items.find((i) => i.key === "reports")?.status).toBe("not_needed");
    expect(onboardingProgress(items)).toBe(100);
  });

  it("never asks for a password in the client requests", () => {
    const text = outstandingRequests(buildChecklist(empty))
      .map((r) => r.request)
      .join(" ");
    expect(text).not.toMatch(/password|otp/i);
  });
});

describe("client onboarding validation", () => {
  it("accepts a valid GSTIN in any case and spacing", () => {
    const r = onboardingProfileSchema.safeParse({ brand_id: BRAND_ID, gstin: "27aapfu 0939f1zv", target_marketplaces: ["amazon"], contacts: [] });
    expect(r.success && r.data.gstin).toBe("27AAPFU0939F1ZV");
  });

  it("rejects a bad GSTIN", () => {
    expect(onboardingProfileSchema.safeParse({ brand_id: BRAND_ID, gstin: "12345", target_marketplaces: ["amazon"], contacts: [] }).success).toBe(false);
  });

  it("refuses passwords and OTPs in account details", () => {
    const base = { brand_id: BRAND_ID, marketplace: "amazon", status: "live", team_access: "none" };
    expect(marketplaceAccountSchema.safeParse({ ...base, seller_id: "A1B2C3" }).success).toBe(true);
    expect(marketplaceAccountSchema.safeParse({ ...base, notes: "Password is Steel@123" }).success).toBe(false);
    expect(marketplaceAccountSchema.safeParse({ ...base, notes: "otp comes to Ravi" }).success).toBe(false);
    expect(marketplaceAccountSchema.safeParse({ ...base, seller_id: "pwd: x" }).success).toBe(false);
  });
});
