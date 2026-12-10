import { describe, expect, it } from "vitest";
import { analyzeProductRows, cleanPrice, mapHeaders } from "@/lib/domain/product-csv";

const row = (sku: string, extra: Record<string, string> = {}) => ({
  sku,
  name: `Item ${sku}`,
  category: "Test",
  mrp: "1000",
  selling_price: "800",
  ...extra,
});

describe("mapHeaders", () => {
  it("accepts common marketplace header names", () => {
    const { mapping, missing } = mapHeaders(["Seller SKU", "Product Name", "MRP", "Selling Price", "Category"]);
    expect(missing).toEqual([]);
    expect(mapping).toMatchObject({ sku: "Seller SKU", name: "Product Name", mrp: "MRP", selling_price: "Selling Price" });
  });

  it("reports missing required columns", () => {
    expect(mapHeaders(["sku", "name"]).missing).toEqual(["mrp", "selling_price"]);
  });
});

describe("cleanPrice", () => {
  it("strips rupee symbols and thousands separators", () => {
    expect(cleanPrice("₹1,299.00")).toBe("1299.00");
    expect(cleanPrice("Rs. 1,299")).toBe("1299");
    expect(cleanPrice("INR 450")).toBe("450");
  });
});

describe("analyzeProductRows", () => {
  it("accepts valid rows", () => {
    const a = analyzeProductRows([row("A-1"), row("A-2")]);
    expect(a.counts).toMatchObject({ total: 2, valid: 2, invalid: 0 });
    expect(a.valid[0]).toMatchObject({ sku: "A-1", mrp: 1000, selling_price: 800 });
  });

  it("flags duplicate SKUs inside the file, case- and space-insensitively", () => {
    const a = analyzeProductRows([row("A-1"), row(" a-1 "), row("A-2")]);
    expect(a.counts.duplicate_in_file).toBe(1);
    expect(a.rows[1]).toMatchObject({ status: "duplicate_in_file", line: 3 });
    expect(a.rows[1].errors[0]).toContain("line 2");
  });

  it("flags SKUs that already exist for the brand", () => {
    const a = analyzeProductRows([row("A-1"), row("B-9")], ["b-9"]);
    expect(a.counts).toMatchObject({ valid: 1, duplicate_existing: 1 });
  });

  it("rejects selling price above MRP and bad numbers", () => {
    const a = analyzeProductRows([row("A-1", { selling_price: "1200" }), row("A-2", { mrp: "abc" }), row("", {})]);
    expect(a.counts.invalid).toBe(3);
    expect(a.rows[0].errors.join()).toContain("cannot be more than MRP");
  });

  it("rejects prices with more than two decimals", () => {
    const a = analyzeProductRows([row("A-1", { mrp: "10.005", selling_price: "9" })]);
    expect(a.rows[0].status).toBe("invalid");
  });

  it("does not count an invalid row's SKU as seen", () => {
    const a = analyzeProductRows([row("A-1", { mrp: "-5" }), row("A-1")]);
    expect(a.rows.map((r) => r.status)).toEqual(["invalid", "valid"]);
  });
});
