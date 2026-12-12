import { describe, expect, it } from "vitest";
import {
  catalogueHeaders,
  catalogueToCsv,
  checkForMarketplace,
  checkListing,
  listingFactsFor,
  missingDetailsFor,
  missingDetailsText,
  normaliseContent,
  unsupportedClaims,
  unsupportedNumbers,
  type ListingContent,
} from "@/lib/domain/listing-content";
import { repeatedTitleWords } from "@/lib/domain/marketplace-templates";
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

describe("marketplace templates", () => {
  const facts = listingFactsFor(details, "Acme", null);
  it("keeps Amazon and Flipkart rules apart", () => {
    const longTitle = `Acme ${"steel ".repeat(1)}${"word ".repeat(32)}`.trim(); // ~165 chars
    const c = { ...good(), amazon_title: longTitle, flipkart_title: longTitle };
    expect(checkForMarketplace(c, facts, "amazon").some((w) => w.field === "amazon_title" && w.message.includes("characters"))).toBe(false);
    expect(checkForMarketplace(c, facts, "flipkart").some((w) => w.field === "flipkart_title" && w.message.includes("under 150"))).toBe(true);
  });
  it("applies Amazon's word-repeat and special-character rules", () => {
    const c = { ...good(), amazon_title: "Acme Box Lunch Box Steel Box_" };
    const msgs = checkForMarketplace(c, facts, "amazon").map((w) => w.message).join(" ");
    expect(msgs).toContain('"box"');
    expect(msgs).toContain("_");
    expect(repeatedTitleWords("Box for the box and the box", 2)).toEqual(["box"]);
    expect(repeatedTitleWords("A box for the kids and the office", 2)).toEqual([]);
  });
  it("only Amazon checks backend keywords", () => {
    const c = { ...good(), backend_keywords: "k ".repeat(130) };
    expect(checkForMarketplace(c, facts, "amazon").some((w) => w.field === "backend_keywords")).toBe(true);
    expect(checkForMarketplace(c, facts, "flipkart").some((w) => w.field === "backend_keywords")).toBe(false);
  });
});

describe("missing details", () => {
  it("asks for required and legal fields, relevant extras and the writer's questions, never sku or name", () => {
    const m = missingDetailsFor({ missing: ["sku", "manufacturer", "hsn_code", "colour", "size"], relevantMissing: ["size"], factsNeeded: ["Care instructions"] });
    expect(m).toEqual(["Manufacturer details (required by law)", "HSN code", "Size", "Care instructions"]);
  });
  it("keeps the request text under the limit and says how many were left out", () => {
    const rows = Array.from({ length: 300 }, (_, i) => ({ sku: `SKU-${i}`, missing: ["Net quantity (required by law)", "Ingredients"] }));
    const text = missingDetailsText(rows, 1000);
    expect(text.length).toBeLessThan(1100);
    expect(text).toMatch(/and \d+ more SKUs/);
  });
});

describe("catalogueToCsv", () => {
  const row = (c: ListingContent) => ({ sku: "LB-900", name: "Box", status: "draft" as const, content: c, approved_at: null, category: "Home > Lunch boxes", attributes: [["Material", "Steel"]] as [string, string][], missing: ["Care instructions"] });
  it("writes a BOM, per-marketplace headers, escaped cells and neutralises formulas", () => {
    const c = { ...good(), description: 'Line one, "quoted"\nLine two', backend_keywords: "=HYPERLINK(1)" };
    const csv = catalogueToCsv([row(c)], "amazon");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(catalogueHeaders("amazon").join(","));
    expect(csv).toContain('"Line one, ""quoted""\nLine two"');
    expect(csv).toContain("'=HYPERLINK(1)");
    expect(csv).toContain("Pending approval");
    expect(csv).toContain("Material: Steel");
  });
  it("uses Flipkart's own title and column names", () => {
    const csv = catalogueToCsv([row(good())], "flipkart");
    expect(csv).toContain("Key feature 1");
    expect(csv).toContain("Acme Steel Lunch Box 900 ml");
    expect(csv).not.toContain("A+ content brief");
    expect(csv).not.toContain("Acme Stainless Steel Lunch Box, 900 ml");
  });
});

describe("validation", () => {
  it("accepts a normalised draft and rejects wrong bullet counts", () => {
    expect(listingContentSchema.safeParse(good()).success).toBe(true);
    expect(listingContentSchema.safeParse({ ...good(), bullets: ["a"] }).success).toBe(false);
    expect(saveListingSchema.safeParse({ id: "nope", content: good(), approve: true }).success).toBe(false);
  });
});
