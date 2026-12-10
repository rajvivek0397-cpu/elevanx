import { describe, expect, it } from "vitest";
import { brandInputSchema } from "@/lib/validation/brand";
import { productInputSchema, productFilterSchema } from "@/lib/validation/product";
import { auditRequestSchema } from "@/lib/validation/audit";
import { safeNextPath } from "@/lib/validation/auth";
import { bucketByMonth } from "@/lib/domain/metrics";
import { discountPercent } from "@/lib/domain/format";

const UUID = "3f1c2b8e-4a5d-4c6e-9f7a-1b2c3d4e5f60";

describe("brandInputSchema", () => {
  const base = { name: "Acme", category: "Footwear", country: "IN" };

  it("normalises a bare domain to https and drops empty optional fields", () => {
    const r = brandInputSchema.parse({ ...base, website_url: "acme.in", contact_email: "", notes: "  " });
    expect(r.website_url).toBe("https://acme.in");
    expect(r.contact_email).toBeUndefined();
    expect(r.onboarding_status).toBe("not_started");
  });

  it("rejects non-web URLs, bad emails and unknown categories", () => {
    expect(brandInputSchema.safeParse({ ...base, website_url: "javascript:alert(1)" }).success).toBe(false);
    expect(brandInputSchema.safeParse({ ...base, website_url: "ftp://acme.in" }).success).toBe(false);
    expect(brandInputSchema.safeParse({ ...base, contact_email: "nope" }).success).toBe(false);
    expect(brandInputSchema.safeParse({ ...base, category: "Spaceships" }).success).toBe(false);
    expect(brandInputSchema.safeParse({ ...base, country: "XX" }).success).toBe(false);
  });

  it("accepts Indian phone formats", () => {
    expect(brandInputSchema.safeParse({ ...base, contact_phone: "+91 98765 43210" }).success).toBe(true);
    expect(brandInputSchema.safeParse({ ...base, contact_phone: "call me" }).success).toBe(false);
  });
});

describe("productInputSchema", () => {
  it("coerces prices and enforces selling price <= MRP", () => {
    expect(productInputSchema.parse({ brand_id: UUID, sku: "X-1", name: "X", mrp: "499", selling_price: "399.5" })).toMatchObject({
      mrp: 499,
      selling_price: 399.5,
    });
    expect(productInputSchema.safeParse({ brand_id: UUID, sku: "X-1", name: "X", mrp: "100", selling_price: "101" }).success).toBe(false);
  });

  it("rejects SKUs with spaces or symbols", () => {
    expect(productInputSchema.safeParse({ brand_id: UUID, sku: "X 1", name: "X", mrp: "1", selling_price: "1" }).success).toBe(false);
  });
});

describe("productFilterSchema", () => {
  it("falls back safely on bad query params", () => {
    expect(productFilterSchema.parse({ page: "-3", brand: "not-a-uuid" })).toMatchObject({ page: 1, brand: undefined });
  });
});

describe("auditRequestSchema", () => {
  it("requires a brand and a web URL", () => {
    expect(auditRequestSchema.safeParse({ brand_id: UUID, website_url: "brand.in" }).success).toBe(true);
    expect(auditRequestSchema.safeParse({ brand_id: UUID, website_url: "" }).success).toBe(false);
  });
});

describe("safeNextPath", () => {
  it("only allows same-site paths", () => {
    expect(safeNextPath("/brands")).toBe("/brands");
    expect(safeNextPath("//evil.com")).toBe("/dashboard");
    expect(safeNextPath("https://evil.com")).toBe("/dashboard");
    expect(safeNextPath("/\\evil.com")).toBe("/dashboard");
  });
});

describe("bucketByMonth", () => {
  it("counts into the last N calendar months, oldest first", () => {
    const now = new Date("2026-12-10T00:00:00Z");
    const r = bucketByMonth(["2026-12-01T10:00:00Z", "2026-11-15T00:00:00Z", "2026-11-02T00:00:00Z", "2025-01-01T00:00:00Z"], 3, now);
    expect(r.map((b) => [b.month, b.brands])).toEqual([
      ["2026-10", 0],
      ["2026-11", 2],
      ["2026-12", 1],
    ]);
  });
});

describe("discountPercent", () => {
  it("rounds the discount and never goes negative", () => {
    expect(discountPercent(1000, 799)).toBe(20);
    expect(discountPercent(100, 100)).toBe(0);
    expect(discountPercent(100, 120)).toBe(0);
  });
});
