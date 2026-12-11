import { describe, expect, it } from "vitest";
import { checkSheetFile, decodeText, parseTextGrid, readGrid } from "@/components/intelligence/read-grid";
import { dateFrom } from "@/lib/domain/pricing-sheet";
import { parseNumber } from "@/lib/domain/product-intelligence";
import { readAdsSheet } from "@/lib/domain/ads-sheet";
import { readSalesSheet } from "@/lib/domain/inventory-sheet";

const utf16le = (text: string, bom = true) => {
  const out = new Uint8Array((bom ? 2 : 0) + text.length * 2);
  if (bom) out.set([0xff, 0xfe]);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    out[(bom ? 2 : 0) + i * 2] = c & 0xff;
    out[(bom ? 2 : 0) + i * 2 + 1] = c >> 8;
  }
  return out;
};

const SEARCH_TERMS =
  "Start Date\tEnd Date\tCampaign Name\tAd Group Name\tTargeting\tMatch Type\tCustomer Search Term\tImpressions\tClicks\tSpend\t7 Day Total Sales\t7 Day Total Orders (#)\r\n" +
  "01-Nov-2026\t30-Nov-2026\tSN Bottles\tAG1\tsteel bottle\tBROAD\tsteel water bottle 1 litre\t1,200\t30\t₹450.50\t₹1,800.00\t3\r\n";

describe("decodeText", () => {
  it("reads UTF-16 tab-separated reports (Excel 'Unicode Text' and some Amazon downloads)", () => {
    expect(decodeText(utf16le("SKU\tUnits\r\nA-1\t4"))).toBe("SKU\tUnits\r\nA-1\t4");
    expect(decodeText(utf16le("SKU\tUnits\r\nA-1\t4", false))).toBe("SKU\tUnits\r\nA-1\t4");
  });
  it("drops the UTF-8 byte-order mark so the first column name still matches", () => {
    expect(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x53, 0x4b, 0x55]))).toBe("SKU");
  });
  it("falls back to Windows-1252 for old Windows exports", () => {
    expect(decodeText(new Uint8Array([0x43, 0x61, 0x66, 0xe9]))).toBe("Café");
  });
});

describe("parseTextGrid", () => {
  it("handles commas, tabs, semicolons and Excel's sep= line", () => {
    expect(parseTextGrid("SKU,Units\nA,1")).toEqual([["SKU", "Units"], ["A", "1"]]);
    expect(parseTextGrid("SKU\tUnits\nA\t1")).toEqual([["SKU", "Units"], ["A", "1"]]);
    expect(parseTextGrid("SKU;Units\nA;1")).toEqual([["SKU", "Units"], ["A", "1"]]);
    expect(parseTextGrid("sep=;\nSKU;Units\nA;1")).toEqual([["SKU", "Units"], ["A", "1"]]);
  });
});

describe("readGrid", () => {
  it("reads a UTF-16 Amazon search term report saved as .txt end to end", async () => {
    const grid = await readGrid(new File([utf16le(SEARCH_TERMS)], "Sponsored_Products_Search_term_report.txt"));
    const sheet = readAdsSheet(grid, "amazon", "search_term");
    expect(sheet.problems).toEqual([]);
    expect(sheet.lines).toHaveLength(1);
    expect(sheet.lines[0]).toMatchObject({ spend: 450.5, sales: 1800, orders: 3 });
    expect(sheet.periodStart).toBe("2026-11-01");
  });
  it("explains old .xls files and web pages saved as .xls/.csv instead of failing silently", async () => {
    await expect(readGrid(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])], "report.csv"))).rejects.toThrow(/old-style Excel/);
    await expect(readGrid(new File(["<html><table></table></html>"], "report.csv"))).rejects.toThrow(/web page/);
  });
});

describe("checkSheetFile", () => {
  const f = (name: string, size = 10) => new File([new Uint8Array(size)], name);
  it("accepts every format the readers understand, in any case", () => {
    for (const n of ["a.csv", "A.CSV", "a.xlsx", "a.txt", "a.tsv", "a.csv.txt"]) expect(checkSheetFile(f(n), 1000)).toBeNull();
  });
  it("tells the user what to do with other files", () => {
    expect(checkSheetFile(f("a.zip"), 1000)).toMatch(/Unzip/);
    expect(checkSheetFile(f("a.csv", 0), 1000)).toMatch(/empty/);
    expect(checkSheetFile(f("a.csv", 2000), 1000)).toMatch(/limit/);
  });
});

describe("dateFrom", () => {
  it.each([
    ["2026-12-01", "2026-12-01"],
    ["2026-12-01T10:22:33+05:30", "2026-12-01"],
    ["2026/12/01", "2026-12-01"],
    ["01/12/2026", "2026-12-01"],
    ["01-12-2026 10:30", "2026-12-01"],
    ["1/12/26", "2026-12-01"],
    ["01-Dec-2026", "2026-12-01"],
    ["1 December 2026", "2026-12-01"],
    ["Dec 01, 2026", "2026-12-01"],
    ["December 1, 2026 10:30 AM IST", "2026-12-01"],
    ["46357", "2026-12-01"],
    [46357, "2026-12-01"],
  ])("%s", (input, want) => expect(dateFrom(input)).toBe(want));
  it("rejects nonsense", () => {
    expect(dateFrom("45/45/2026")).toBeNull();
    expect(dateFrom("soon")).toBeNull();
  });
});

describe("parseNumber", () => {
  it.each([
    ["₹1,299.00", 1299],
    ["Rs. 1299", 1299],
    ["1,299 INR", 1299],
    ["₹ 1,299", 1299],
    ["12.5%", 12.5],
    ["(50.25)", -50.25],
    [".5", 0.5],
  ])("%s", (input, want) => expect(parseNumber(input)).toBe(want));
  it("treats a dash as empty", () => expect(parseNumber("-")).toBeUndefined());
});

describe("sales history dates", () => {
  it("accepts order dates with a time and month names", () => {
    const sheet = readSalesSheet(
      [
        ["Order Date", "SKU", "Quantity"],
        ["Dec 01, 2026 10:30:00", "A-1", "2"],
        ["02-Dec-2026", "A-1", "1"],
      ],
      "flipkart",
    );
    expect(sheet.problems).toEqual([]);
    expect(sheet.lines.map((l) => l.sold_on)).toEqual(["2026-12-01", "2026-12-02"]);
  });
});

describe("seller-hub .xls downloads", () => {
  it("lets .xls names through to be checked by their contents", () => {
    expect(checkSheetFile(new File([new Uint8Array(10)], "listing.xls"), 1000)).toBeNull();
  });
  it("reads a web-page table saved as .xls", async () => {
    const html = "<html><body><table><tr><th>Seller SKU Id</th><th>FSN</th><th>Your Selling Price</th></tr><tr><td>SN-1</td><td>BOTX1</td><td>&#8377;1,299</td></tr></table></body></html>";
    const grid = await readGrid(new File([html], "listing.xls"));
    expect(grid).toEqual([["Seller SKU Id", "FSN", "Your Selling Price"], ["SN-1", "BOTX1", "₹1,299"]]);
  });
  it("explains a true old-style .xls file", async () => {
    await expect(readGrid(new File([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])], "listing.xls"))).rejects.toThrow(/Save As/);
  });
  it("picks the sheet the caller scores highest", async () => {
    const csv = "a\nb\nc";
    expect(await readGrid(new File([csv], "x.csv"), () => 0)).toEqual([["a"], ["b"], ["c"]]);
  });
});

describe("impossible dates", () => {
  it("rejects days that don't exist", () => {
    expect(dateFrom("31/04/2026")).toBeNull();
    expect(dateFrom("2026-02-30")).toBeNull();
    expect(dateFrom("29/02/2028")).toBe("2028-02-29");
  });
});
