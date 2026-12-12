// Builds a client report for the Steelnest sample brand from the sample files,
// with the same plain-code functions the app runs on uploads. AI-written parts
// are left out, as if no Claude summaries had been generated yet.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Papa from "papaparse";
import { analyseAds, DEFAULT_ADS_SETTINGS, type AdsUploadInfo } from "@/lib/domain/ads";
import { readAdsSheet } from "@/lib/domain/ads-sheet";
import { analyseInventory, buildAlerts, DEFAULT_INVENTORY_SETTINGS, type StockLine, type StockSource } from "@/lib/domain/inventory";
import { readSalesSheet, readStockSheet } from "@/lib/domain/inventory-sheet";
import { analyseMarketplaceLeakage, type CatalogueItem } from "@/lib/domain/marketplace-leakage";
import { readListingsSheet, readSalesReportSheet } from "@/lib/domain/marketplace-report";
import { analyzeSheet, gridToRecords } from "@/lib/domain/product-intelligence";
import { DEFAULT_PRICING_SETTINGS, priceSku, summarisePricing } from "@/lib/domain/pricing";
import { readPricingSheet } from "@/lib/domain/pricing-sheet";
import { lossMakers, performanceSection, type ClientReportData } from "@/lib/domain/client-report";
import { analysePerformance, type PerfDailyLine, type PerfSalesLine, type PerfUpload } from "@/lib/domain/marketplace-performance";

const grid = (name: string) => Papa.parse<unknown[]>(readFileSync(join(process.cwd(), "tests", "fixtures", name), "utf8"), { skipEmptyLines: "greedy" }).data;

export function steelnestReport(): ClientReportData {
  // Catalogue (Product intelligence)
  const { headers, records } = gridToRecords(grid("elevanx-sample-sku-sheet.csv"));
  const sheet = analyzeSheet(records, headers);
  const catalogue: CatalogueItem[] = sheet.items.map((i) => ({ sku: i.details.sku, name: i.details.name, mrp: i.details.mrp ?? 0, selling_price: i.details.selling_price ?? 0 }));

  // Pricing
  const pricingSheet = readPricingSheet(grid("elevanx-sample-pricing-sheet.csv"));
  const rows = sheet.items.map((i) => {
    const d = i.details;
    const c = pricingSheet.costs.find((x) => x.sku === d.sku);
    const comps = pricingSheet.competitors.filter((x) => x.sku === d.sku).map((x) => ({ marketplace: x.marketplace, competitor: x.competitor, price: x.price }));
    return priceSku(
      { sku: d.sku, name: d.name, category: d.category, mrp: d.mrp, sellingPrice: d.selling_price, gstRate: d.gst_rate, weight: d.weight, dimensions: d.dimensions },
      c ? { unitCost: c.unit_cost, packagingCost: c.packaging_cost, otherCost: c.other_cost } : null,
      comps,
      DEFAULT_PRICING_SETTINGS,
    );
  });

  // Marketplace leakage
  const fkOrders = readSalesReportSheet(grid("steelnest-sample-flipkart-orders.csv"));
  const leakage = analyseMarketplaceLeakage(
    [
      {
        marketplace: "amazon",
        listings: { file: "steelnest-sample-amazon-listings.csv", lines: readListingsSheet(grid("steelnest-sample-amazon-listings.csv")).lines },
        sales: { file: "steelnest-sample-amazon-business-report.csv", from: "2026-11-11", to: "2026-12-10", lines: readSalesReportSheet(grid("steelnest-sample-amazon-business-report.csv")).lines },
      },
      {
        marketplace: "flipkart",
        listings: { file: "steelnest-sample-flipkart-listings.csv", lines: readListingsSheet(grid("steelnest-sample-flipkart-listings.csv")).lines },
        sales: { file: "steelnest-sample-flipkart-orders.csv", from: fkOrders.periodStart!, to: fkOrders.periodEnd!, lines: fkOrders.lines },
      },
    ],
    catalogue,
  );

  // Inventory
  const stockFile = (name: string, source: StockSource): StockLine[] => {
    const s = readStockSheet(grid(name));
    return s.lines.map((l) => ({ ...l, source, as_of: s.asOf ?? "2026-12-10" }));
  };
  const stock = [
    ...stockFile("steelnest-sample-amazon-fba-inventory.csv", "amazon"),
    ...stockFile("steelnest-sample-flipkart-stock.csv", "flipkart"),
    ...stockFile("steelnest-sample-warehouse-stock.csv", "warehouse"),
  ];
  const sales = readSalesSheet(grid("steelnest-sample-sales-history.csv"), "other").lines;
  const settings = DEFAULT_INVENTORY_SETTINGS;
  const analysis = analyseInventory({
    stock,
    sales,
    settings,
    pricingCosts: new Map(),
    catalogueSkus: new Set(catalogue.map((c) => c.sku)),
    catalogueNames: new Map(catalogue.map((c) => [c.sku, c.name])),
  });

  // Ads
  const adFiles = [
    { name: "steelnest-sample-amazon-search-term-report.csv", marketplace: "amazon", type: "search_term" },
    { name: "steelnest-sample-amazon-advertised-product-report.csv", marketplace: "amazon", type: "product" },
    { name: "steelnest-sample-flipkart-ads-fsn-report.csv", marketplace: "flipkart", type: "product" },
  ] as const;
  const adSheets = adFiles.map((f) => ({ f, s: readAdsSheet(grid(f.name), f.marketplace, f.type) }));
  const uploads: AdsUploadInfo[] = adSheets.map(({ f, s }) => ({ marketplace: f.marketplace, report_type: f.type, period_start: s.periodStart, period_end: s.periodEnd }));
  const ads = analyseAds(
    adSheets.flatMap(({ s }) => s.lines),
    uploads,
    DEFAULT_ADS_SETTINGS,
  );
  const starts = ads.marketplaces.map((m) => m.periodStart).filter((d): d is string => !!d).sort();
  const ends = ads.marketplaces.map((m) => m.periodEnd).filter((d): d is string => !!d).sort();

  // Marketplace performance: the order files and two months of business reports.
  const perfUploads: PerfUpload[] = [];
  const perfLines: PerfSalesLine[] = [];
  const perfDaily: PerfDailyLine[] = [];
  (
    [
      ["steelnest-sample-amazon-orders-90-days.csv", "amazon"],
      ["steelnest-sample-flipkart-orders-90-days.csv", "flipkart"],
      ["steelnest-sample-amazon-business-report-october.csv", "amazon", "2026-10-01", "2026-10-31"],
      ["steelnest-sample-amazon-business-report-november.csv", "amazon", "2026-11-01", "2026-11-30"],
    ] as const
  ).forEach(([name, marketplace, from, to], i) => {
    const s = readSalesReportSheet(grid(name));
    const id = `p${i}`;
    perfUploads.push({ id, marketplace, file_name: name, period_start: s.periodStart ?? from!, period_end: s.periodEnd ?? to!, daily_rows: s.daily.length });
    perfLines.push(...s.lines.map((l) => ({ upload_id: id, sku: l.sku, title: l.title, units: l.units, revenue: l.revenue, sessions: l.sessions, buy_box_pct: l.buy_box_pct })));
    perfDaily.push(...s.daily.map((d) => ({ ...d, marketplace })));
  });
  const performance = performanceSection(analysePerformance({ uploads: perfUploads, lines: perfLines, daily: perfDaily, health: [] }), null);

  return {
    brand: { id: "00000000-0000-4000-8000-000000000001", name: "Steelnest (Sample)", category: "Kitchen & dining", country: "IN", website_url: "https://steelnest.example.com" },
    preparedBy: "ElevanX Growth Team",
    generatedAt: "2026-12-11T10:00:00.000Z",
    audit: null,
    launch: null,
    performance,
    leakage,
    catalogue: { runId: "run-1", fileName: "elevanx-sample-sku-sheet.csv", createdAt: "2026-12-11T09:00:00.000Z", summary: sheet.summary, insights: null, listings: { written: 0, approved: 0 } },
    pricing: { runId: "run-1", createdAt: "2026-12-11T09:00:00.000Z", targetMarginPct: DEFAULT_PRICING_SETTINGS.targetMarginPct, summary: summarisePricing(rows, DEFAULT_PRICING_SETTINGS), lossMakers: lossMakers(rows), report: null },
    inventory: { summary: analysis.summary, alerts: buildAlerts(analysis, settings), stockAsOf: "2026-12-10", report: null },
    ads: {
      targetAcosPct: DEFAULT_ADS_SETTINGS.targetAcosPct,
      totals: ads.totals,
      period: starts.length ? { from: starts[0], to: ends[ends.length - 1] } : null,
      negatives: ads.terms.negate.length,
      toScale: ads.terms.scale.length,
      report: null,
    },
    research: null,
    unavailable: [],
  };
}
