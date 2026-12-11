import { describe, expect, it } from "vitest";
import {
  EXPORT_HEADERS,
  checkListing,
  listingFactsFor,
  listingsToCsv,
  normaliseContent,
  unsupportedClaims,
  unsupportedNumbers,
  type ListingContent,
} from "@/lib/domain/listing-content";
import { listingContentSchema, saveListingSchema } from "@/lib/validation/listing-content";

const details = {
  sku: "LB-900",
  name: "Acme Steel Lunch Box 900 ml",
  brand: "Acme",
  category: "Kitchen",
  mrp: 999,
  selling_price: 799,
  description: "Three-compartment stainless steel lunch box.",
  bullets: ["Leak proof lid"],
  images: ["https://x/1.jpg"],
  material: "Stainless steel",
  net_quantity: "900 ml",
  stock: 12,
  extra: { "Pack contents": "1 box, 3 containers" },
};

const good = (): ListingContent =>
  normaliseContent({
    amazon_title: "Acme Stainless Steel Lunch Box, 900 ml, 3 Containers",
    flipkart_title: "Acme Steel Lunch Box 900 ml",
    bullets: ["Leak Proof: tight lid", "Three Containers: keep food apart", "Steel: easy to clean", "Compact: fits a bag", "Everyday: office and school"],
    description: "A stainless steel lunch box with three containers.",
    backend_keywords: ["tiffin", "dabba", "office lunch"],
    aplus_brief: { headline: "Lunch, sorted", modules: [{ heading: "Three containers", copy: "Keep food apart", image_idea: "Open box top view" }] },
    facts_needed: ["Care instructions"],
  });

describe("listingFactsFor", () => {
  it("keeps product facts and drops prices, stock and images", () => {
    const facts = listingFactsFor(details, "Acme Brand", { marketplace_category: "Home > Lunch boxes", product_type: "Lunch box", inferred_attributes: [] });
    expect(facts).toMatchObject({ sku: "LB-900", brand: "Acme", material: "Stainless steel", product_type: "Lunch box" });
    expect(facts).not.toHaveProperty("mrp");
    expect(facts).not.toHaveProperty("selling_price");
    expect(facts).not.toHaveProperty("stock");
    expect(facts).not.toHaveProperty("images");
    expect(facts).not.toHaveProperty("details_found_in_text");
  });
  it("falls back to the brand name when the sheet has none", () => {
    expect(listingFactsFor({ ...details, brand: undefined }, "Acme Brand", null).brand).toBe("Acme Brand");
  });
});

describe("normaliseContent", () => {
  it("always returns five bullets and joins keywords without commas", () => {
    const c = normaliseContent({ bullets: ["a", "", "b"], backend_keywords: ["x, y", "z"] });
    expect(c.bullets).toEqual(["a", "b", "", "", ""]);
    expect(c.backend_keywords).toBe("x y z");
  });
});

describe("fact guard", () => {
  const facts = listingFactsFor(details, "Acme", null);
  it("passes numbers found in the data", () => {
    expect(unsupportedNumbers(good(), facts)).toEqual([]);
  });
  it("flags invented numbers and claims", () => {
    const c = { ...good(), bullets: ["Keeps food warm for 12 hours", "BPA free and FDA certified", "", "", ""] };
    expect(unsupportedNumbers(c, facts)).toEqual(["12"]);
    expect(unsupportedClaims(c, facts)).toEqual(expect.arrayContaining(["fda", "certified"]));
  });
});

describe("checkListing", () => {
  const facts = listingFactsFor(details, "Acme", null);
  it("is clean for a good draft", () => {
    expect(checkListing(good(), facts)).toEqual([]);
  });
  it("flags marketplace style problems", () => {
    const c = { ...good(), amazon_title: `Best ${"x".repeat(210)}!`, backend_keywords: "k ".repeat(130), bullets: ["a", "", "", "", ""] };
    const fields = checkListing(c, facts).map((w) => w.field);
    expect(fields).toEqual(expect.arrayContaining(["amazon_title", "bullets", "backend_keywords"]));
    expect(checkListing(c, facts).some((w) => w.message.includes("start with the brand"))).toBe(true);
  });
});

describe("listingsToCsv", () => {
  it("writes a BOM, headers, escaped cells and neutralises formulas", () => {
    const c = { ...good(), description: 'Line one, "quoted"\nLine two', backend_keywords: "=HYPERLINK(1)" };
    const csv = listingsToCsv([{ sku: "LB-900", name: "Box", content: c, approved_at: "2026-12-11T10:00:00Z" }]);
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv).toContain(EXPORT_HEADERS.join(","));
    expect(csv).toContain('"Line one, ""quoted""\nLine two"');
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).toContain("2026-12-11");
  });
});

describe("validation", () => {
  it("accepts a normalised draft and rejects wrong bullet counts", () => {
    expect(listingContentSchema.safeParse(good()).success).toBe(true);
    expect(listingContentSchema.safeParse({ ...good(), bullets: ["a"] }).success).toBe(false);
    expect(saveListingSchema.safeParse({ id: "nope", content: good(), approve: true }).success).toBe(false);
  });
});
