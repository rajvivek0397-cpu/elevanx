import { describe, expect, it } from "vitest";
import {
  LINE_KEY,
  analyzeSheet,
  extractDetails,
  gridToRecords,
  isValidGtin,
  mapColumns,
  missingRequiredColumns,
  parseNumber,
  scoreSku,
} from "@/lib/domain/product-intelligence";

const longTitle = "Acme Stainless Steel Lunch Box, 3 Containers, Leak Proof, 900 ml, Silver";
const longDescription =
  "A leak-proof stainless steel lunch box with three containers that keeps food fresh for hours. Microwave-safe lids, dishwasher safe, ideal for office and school use.";

const fullRow = {
  "Seller SKU": "LB-001",
  "Product Name": longTitle,
  Category: "Kitchen Storage",
  Brand: "Acme",
  MRP: "₹1,299",
  "Selling Price": "Rs. 999",
  Description: longDescription,
  "Bullet Point 1": "Leak proof",
  "Bullet Point 2": "Food grade steel",
  "Bullet Point 3": "Three containers",
  "Image URLs": "https://cdn.x/1.jpg, https://cdn.x/2.jpg | https://cdn.x/3.jpg https://cdn.x/4.jpg",
  "HSN Code": "73239390",
  "GST %": "18",
  EAN: "8901234567893",
  "Weight (kg)": "0.6",
  Length: "20",
  Width: "12",
  Height: "8",
  Colour: "Silver",
  Size: "900 ml",
  Material: "Stainless steel",
  "Net Quantity": "1 set",
  "Country of Origin": "India",
  Manufacturer: "Acme Pvt Ltd, Mumbai",
  Keywords: "tiffin, lunch box",
  Stock: "40",
};

describe("mapColumns", () => {
  it("recognises common marketplace headers, numbered bullets and image columns", () => {
    const m = mapColumns(Object.keys(fullRow));
    expect(m.fields.sku).toBe("Seller SKU");
    expect(m.fields.name).toBe("Product Name");
    expect(m.fields.selling_price).toBe("Selling Price");
    expect(m.fields.images).toBe("Image URLs");
    expect(m.fields.weight).toBe("Weight (kg)");
    expect(m.fields.gst_rate).toBe("GST %");
    expect(m.bulletColumns).toEqual(["Bullet Point 1", "Bullet Point 2", "Bullet Point 3"]);
    expect(missingRequiredColumns(m)).toEqual([]);
  });

  it("reports missing SKU and title columns", () => {
    expect(missingRequiredColumns(mapColumns(["Foo", "Price"]))).toEqual(["sku", "name"]);
  });
});

describe("extractDetails", () => {
  it("cleans prices, splits image lists and combines dimensions", () => {
    const d = extractDetails(fullRow, mapColumns(Object.keys(fullRow)));
    expect(d.mrp).toBe(1299);
    expect(d.selling_price).toBe(999);
    expect(d.images).toHaveLength(4);
    expect(d.bullets).toHaveLength(3);
    expect(d.dimensions).toBe("20 x 12 x 8");
    expect(d.unparsed).toEqual({});
  });

  it("treats N/A as empty and keeps unreadable numbers for reporting", () => {
    const row = { SKU: "A1", Title: "x", MRP: "N/A", Price: "call us" };
    const d = extractDetails(row, mapColumns(Object.keys(row)));
    expect(d.mrp).toBeUndefined();
    expect(d.unparsed).toEqual({ selling_price: "call us" });
  });
});

describe("parseNumber and isValidGtin", () => {
  it("parses rupee strings", () => {
    expect(parseNumber("INR 2,499.50")).toBe(2499.5);
    expect(parseNumber(12)).toBe(12);
    expect(parseNumber("abc")).toBeUndefined();
  });
  it("checks barcode check digits", () => {
    expect(isValidGtin("4006381333931")).toBe(true); // valid EAN-13
    expect(isValidGtin("4006381333932")).toBe(false);
    expect(isValidGtin("036000291452")).toBe(true); // valid UPC-A
    expect(isValidGtin("12345")).toBe(false);
  });
});

describe("analyzeSheet", () => {
  it("scores a complete, clean SKU as ready to list", () => {
    const row = { ...fullRow, EAN: "4006381333931" };
    const { items, summary } = analyzeSheet([row]);
    expect(items[0].missing).toEqual([]);
    expect(items[0].issues).toEqual([]);
    expect(items[0].completeness).toBe(100);
    expect(items[0].readiness).toBe(100);
    expect(summary.readyToList).toBe(1);
  });

  it("flags missing details and listing problems", () => {
    const rows = [
      { SKU: "A1", Title: "BEST STEEL BOTTLE ON SALE", MRP: "500", "Selling Price": "600", "HSN Code": "12", "GST Rate": "15" },
      { SKU: "a1 ", Title: "BEST STEEL BOTTLE ON SALE", MRP: "1000", "Selling Price": "200" },
      { SKU: "", Title: "" },
    ];
    const { items, summary } = analyzeSheet(rows);
    expect(items).toHaveLength(2);
    expect(summary.skippedRows).toBe(1);
    const codes = items[0].issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["title_short", "title_caps", "title_promo", "price_above_mrp", "hsn_invalid", "gst_unusual"]));
    expect(items[0].missing).toEqual(expect.arrayContaining(["description", "images", "bullets"]));
    expect(items[0].readiness).toBeLessThan(50);
    const second = items[1].issues.map((i) => i.code);
    expect(second).toEqual(expect.arrayContaining(["duplicate_sku", "duplicate_title", "discount_deep"]));
    expect(summary.critical).toBe(2);
    expect(summary.issues[0].severity).toBe("critical");
    expect(summary.coverage.find((c) => c.key === "description")?.inSheet).toBe(false);
  });

  it("uses the sheet's own line numbers from gridToRecords", () => {
    const grid = [
      ["Product master - Acme", null],
      ["Fill one row per SKU", null],
      ["SKU", "Product Name", "MRP"],
      ["A1", "Thing", 100],
      [null, null, null],
      ["A2", "Other thing", 200],
    ];
    const { headers, records, headerLine } = gridToRecords(grid);
    expect(headerLine).toBe(3);
    expect(headers).toEqual(["SKU", "Product Name", "MRP"]);
    expect(records.map((r) => r[LINE_KEY])).toEqual([4, 6]);
    const { items } = analyzeSheet(records, headers);
    expect(items.map((i) => i.line)).toEqual([4, 6]);
    expect(items[0].details.mrp).toBe(100);
  });
});

describe("title promo check", () => {
  it("allows product words like 'hot and cold' and 'BPA free'", () => {
    const row = { SKU: "B1", Title: "Insulated Steel Bottle 1 Litre, Hot and Cold, BPA Free, Leak Proof Cap" };
    expect(analyzeSheet([row]).items[0].issues.map((i) => i.code)).not.toContain("title_promo");
  });
  it("flags selling claims", () => {
    const row = { SKU: "B2", Title: "Insulated Steel Bottle 1 Litre with Free Shipping, Best Seller of 2026" };
    expect(analyzeSheet([row]).items[0].issues.map((i) => i.code)).toContain("title_promo");
  });
});

describe("scoreSku", () => {
  it("caps readiness below 50 when there is a critical problem", () => {
    expect(scoreSku([], [{ code: "price_above_mrp", severity: "critical", message: "" }]).readiness).toBeLessThanOrEqual(49);
  });
});
