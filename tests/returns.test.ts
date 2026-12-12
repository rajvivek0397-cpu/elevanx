import { readFileSync } from "node:fs";
import { join } from "node:path";
import Papa from "papaparse";
import { describe, expect, it } from "vitest";
import { guessReport } from "@/lib/domain/marketplace-report";
import {
  analyseReturns,
  itemStatusFrom,
  paymentFrom,
  pincodeFrom,
  readOrderLines,
  readReturnsSheet,
  reasonCategory,
  returnStatusFrom,
  returnsFromOrders,
  returnTypeFrom,
  type AnalysisItem,
  type AnalysisOrder,
  type AnalysisReturn,
} from "@/lib/domain/returns";
import { importReturnsReportSchema, orderLinesSchema, returnsReportSchema } from "@/lib/validation/returns";
import { importSalesReportSchema } from "@/lib/validation/marketplace-report";

const fixture = (name: string) => Papa.parse<unknown[]>(readFileSync(join(__dirname, "fixtures", name), "utf8"), { skipEmptyLines: "greedy" }).data;
const BRAND = "00000000-0000-4000-8000-000000000001";

describe("classifying the marketplaces' words", () => {
  it("keeps RTO apart from customer returns", () => {
    expect(returnTypeFrom("courier_return")).toBe("rto");
    expect(returnTypeFrom("customer_return")).toBe("customer_return");
    expect(returnTypeFrom("C-Returns", "Completed", "Item arrived damaged")).toBe("customer_return");
    expect(returnTypeFrom("", "", "UNDELIVERABLE_REFUSED")).toBe("rto");
    expect(returnTypeFrom("RTO")).toBe("rto");
    expect(itemStatusFrom("Shipped - Returned to Seller")).toBe("rto");
    expect(itemStatusFrom("RETURNED")).toBe("returned");
    expect(itemStatusFrom("Cancelled")).toBe("cancelled");
    expect(itemStatusFrom("DELIVERED")).toBe("delivered");
    expect(itemStatusFrom("Pending")).toBe("pending");
    expect(itemStatusFrom("Shipped")).toBe("shipped");
  });

  it("groups reasons, statuses, payment and pincodes", () => {
    expect(reasonCategory("Item arrived damaged", "customer_return")).toBe("damaged");
    expect(reasonCategory("Customer rejected the order: Did not want to pay cash", "rto")).toBe("customer_refused");
    expect(reasonCategory("UNDELIVERABLE_INSUFFICIENT_ADDRESS", "rto")).toBe("address_issue");
    expect(reasonCategory("Wrong product delivered", "customer_return")).toBe("wrong_item");
    expect(reasonCategory("Bought by mistake", "customer_return")).toBe("no_longer_needed");
    expect(reasonCategory("", "rto")).toBe("unknown");
    expect(returnStatusFrom("Completed", null)).toBe("closed");
    expect(returnStatusFrom("in_transit", null)).toBe("in_transit");
    expect(returnStatusFrom("return_requested", null)).toBe("requested");
    expect(returnStatusFrom("", "2026-11-01")).toBe("received");
    expect(paymentFrom("COD")).toBe("cod");
    expect(paymentFrom("Other")).toBe("prepaid");
    expect(paymentFrom("Prepaid")).toBe("prepaid");
    expect(paymentFrom("")).toBe("unknown");
    expect(pincodeFrom("302001")).toBe("302001");
    expect(pincodeFrom("302001.0")).toBe("302001");
    expect(pincodeFrom("12345")).toBeNull();
  });
});

describe("Steelnest sample files", () => {
  it("are recognised as returns reports", () => {
    expect(guessReport(fixture("steelnest-sample-amazon-returns-report.csv"), "steelnest-sample-amazon-returns-report.csv")).toEqual({ marketplace: "amazon", kind: "returns" });
    expect(guessReport(fixture("steelnest-sample-flipkart-returns-report.csv"), "returns.csv")).toEqual({ marketplace: "flipkart", kind: "returns" });
    expect(guessReport(fixture("steelnest-sample-flipkart-orders-90-days.csv"), "orders.csv")).toEqual({ marketplace: "flipkart", kind: "sales" });
  });

  it("reads the Amazon returns report", () => {
    const sheet = readReturnsSheet(fixture("steelnest-sample-amazon-returns-report.csv"), "amazon");
    expect(sheet.problems).toEqual([]);
    expect(sheet.lines.length).toBeGreaterThan(30);
    expect(sheet.found).toMatchObject({ type: true, reason: true, value: true, courier: true, pincode: true });
    expect(sheet.lines.some((l) => l.return_type === "rto")).toBe(true);
    const damaged = sheet.lines.find((l) => l.reason_category === "damaged")!;
    expect(damaged).toMatchObject({ return_type: "customer_return", quantity: 1 });
    expect(damaged.order_value).toBeGreaterThan(0);
    expect(sheet.periodStart! <= sheet.periodEnd!).toBe(true);
    expect(importReturnsReportSchema.safeParse({ brand_id: BRAND, marketplace: "amazon", file_name: "r.csv", period_start: sheet.periodStart, period_end: sheet.periodEnd, lines: sheet.lines }).success).toBe(true);
  });

  it("reads the Flipkart returns report, where RTO is a courier return", () => {
    const sheet = readReturnsSheet(fixture("steelnest-sample-flipkart-returns-report.csv"), "flipkart");
    expect(sheet.problems).toEqual([]);
    expect(sheet.lines.filter((l) => l.return_type === "rto")).toHaveLength(14);
    expect(sheet.lines.filter((l) => l.return_type === "customer_return")).toHaveLength(9);
    expect(sheet.lines.every((l) => /^OD/.test(l.marketplace_order_id))).toBe(true);
    expect(sheet.lines.filter((l) => l.return_type === "rto").every((l) => ["customer_refused", "customer_unavailable"].includes(l.reason_category))).toBe(true);
  });

  it("takes order lines from the orders reports the sales upload already reads", () => {
    const amz = readOrderLines(fixture("steelnest-sample-amazon-orders-90-days.csv"), "amazon");
    expect(amz.found).toMatchObject({ payment: true, pincode: true, courier: true, value: true });
    expect(amz.lines.length).toBe(909);
    expect(amz.lines.filter((l) => l.item_status === "rto")).toHaveLength(41);
    expect(amz.lines.filter((l) => l.item_status === "cancelled")).toHaveLength(20);
    expect(orderLinesSchema.safeParse(amz.lines).success).toBe(true);
    const fromOrders = returnsFromOrders(amz.lines);
    expect(fromOrders).toHaveLength(41);
    expect(fromOrders.every((r) => r.return_type === "rto" && r.return_status === "received")).toBe(true);

    const fk = readOrderLines(fixture("steelnest-sample-flipkart-orders-90-days.csv"), "flipkart");
    expect(fk.lines[0].marketplace_order_id).toMatch(/^OD/);
    expect(returnsFromOrders(fk.lines).every((r) => r.return_type === "customer_return")).toBe(true);
    // A sales upload carries its order lines along, so nothing is uploaded twice.
    const ok = importSalesReportSchema.safeParse({
      brand_id: BRAND,
      marketplace: "flipkart",
      file_name: "orders.csv",
      period_start: "2026-09-12",
      period_end: "2026-12-10",
      lines: [{ sku: "A", listing_id: null, title: null, units: 1, revenue: null, sessions: null, page_views: null, buy_box_pct: null }],
      orders: fk.lines,
    });
    expect(ok.success).toBe(true);
    // Business reports have no order IDs: nothing for this agent.
    expect(readOrderLines(fixture("steelnest-sample-amazon-business-report.csv"), "amazon").lines).toEqual([]);
  });

  it("adds up the sample brand end to end", () => {
    // Simulate what the database holds after uploading the four files.
    const orders: AnalysisOrder[] = [];
    const items: AnalysisItem[] = [];
    const returns = new Map<string, AnalysisReturn>();
    for (const [file, mk] of [
      ["steelnest-sample-amazon-orders-90-days.csv", "amazon"],
      ["steelnest-sample-flipkart-orders-90-days.csv", "flipkart"],
    ] as const) {
      const lines = readOrderLines(fixture(file), mk).lines;
      for (const l of lines) {
        const id = `${mk}|${l.marketplace_order_id}`;
        if (!orders.some((o) => o.id === id)) orders.push({ id, marketplace: mk, marketplace_order_id: l.marketplace_order_id, order_date: l.order_date, payment_method: l.payment_method, customer_pincode: l.customer_pincode, customer_city: l.customer_city, courier_partner: l.courier_partner });
        items.push({ order_id: id, sku: l.sku, quantity: l.quantity, item_value: l.item_value, item_status: l.item_status });
      }
      for (const r of returnsFromOrders(lines)) returns.set(`${mk}|${r.marketplace_order_id}|${r.sku}`, { ...r, marketplace: mk, source: "orders_report" });
    }
    for (const [file, mk] of [
      ["steelnest-sample-amazon-returns-report.csv", "amazon"],
      ["steelnest-sample-flipkart-returns-report.csv", "flipkart"],
    ] as const) {
      for (const r of readReturnsSheet(fixture(file), mk).lines) returns.set(`${mk}|${r.marketplace_order_id}|${r.sku}`, { ...r, marketplace: mk, source: "returns_report" });
    }
    const a = analyseReturns({ orders, items, returns: [...returns.values()], products: [{ sku: "SAMPLE-ST-002", name: "Bottle", selling_price: 649 }] });

    expect(a.totals.rto).toBe(41 + 14);
    expect(a.totals.outsideOrders).toBe(0);
    expect(a.totals.customerReturnRatePct).not.toBeNull();
    expect(a.totals.moneyLost).toBeGreaterThan(0);
    expect(a.totals.writeOff).toBeGreaterThan(0);
    expect(a.byMarketplace.map((m) => m.key)).toEqual(["amazon", "flipkart"]);
    // The story in the sample: COD orders come back undelivered far more often.
    const cod = a.byPayment.find((p) => p.key === "cod")!;
    const prepaid = a.byPayment.find((p) => p.key === "prepaid")!;
    expect(cod.rtoRatePct!).toBeGreaterThan(prepaid.rtoRatePct! * 3);
    // The bottle comes back damaged or defective most.
    const bottle = a.bySku.find((s) => s.key === "SAMPLE-ST-002")!;
    expect(bottle.flags).toContain("high_returns");
    expect(bottle.name).toBe("Bottle");
    expect(a.byPincode[0].rto).toBeGreaterThan(0);
    expect(a.byCourier.find((c) => c.key === "SHADOWFAX")!.rto).toBeGreaterThan(0);
    expect(a.reasons.find((r) => r.type === "rto" && r.category === "customer_refused")).toBeTruthy();
    expect(a.notes).toEqual([]);
    // Money adds up across marketplaces.
    expect(a.byMarketplace.reduce((n, m) => n + m.moneyLost, 0)).toBeCloseTo(a.totals.moneyLost, 2);
  });
});

describe("analyseReturns", () => {
  const order = (id: string, extra: Partial<AnalysisOrder> = {}): AnalysisOrder => ({
    id,
    marketplace: "amazon",
    marketplace_order_id: id,
    order_date: "2026-11-01",
    payment_method: "prepaid",
    customer_pincode: null,
    customer_city: null,
    courier_partner: null,
    ...extra,
  });
  const ret = (id: string, type: "rto" | "customer_return", extra: Partial<AnalysisReturn> = {}): AnalysisReturn => ({
    marketplace: "amazon",
    marketplace_order_id: id,
    sku: "BOT1001",
    return_type: type,
    reason_category: "unknown",
    return_reason: null,
    quantity: 1,
    order_value: null,
    return_status: "received",
    payment_method: "unknown",
    courier_partner: null,
    customer_pincode: null,
    return_date: null,
    source: "returns_report",
    ...extra,
  });

  it("works out the 1,000 orders, 150 returns example", () => {
    const orders = Array.from({ length: 1000 }, (_, i) => order(`O${i}`, { payment_method: i < 400 ? "cod" : "prepaid" }));
    const items = orders.map((o): AnalysisItem => ({ order_id: o.id, sku: "BOT1001", quantity: 1, item_value: 649, item_status: "shipped" }));
    const returns = [
      ...Array.from({ length: 100 }, (_, i) => ret(`O${i}`, "rto")),
      ...Array.from({ length: 50 }, (_, i) => ret(`O${500 + i}`, "customer_return", { reason_category: i < 10 ? "damaged" : "size_fit" })),
    ];
    const a = analyseReturns({ orders, items, returns, products: [] });
    expect(a.totals.returnRatePct).toBe(15);
    expect(a.totals.rtoRatePct).toBe(10);
    expect(a.totals.customerReturnRatePct).toBe(5);
    expect(a.byPayment.find((p) => p.key === "cod")!.rtoRatePct).toBe(25);
    expect(a.byPayment.find((p) => p.key === "prepaid")!.rtoRatePct).toBe(0);
    // 100 RTO × ₹120 + 50 returns × ₹100 + 10 damaged × ₹649 written off.
    expect(a.totals.moneyLost).toBe(100 * 120 + 50 * 100 + 10 * 649);
    expect(a.totals.valueReturned).toBe(150 * 649);
    expect(a.bySku[0].flags).toEqual([]);
  });

  it("keeps returns of orders outside the uploaded orders out of the rates", () => {
    const a = analyseReturns({
      orders: [order("A")],
      items: [{ order_id: "A", sku: "BOT1001", quantity: 1, item_value: 100, item_status: "shipped" }],
      returns: [ret("A", "customer_return"), ret("OLD", "customer_return")],
      products: [],
    });
    expect(a.totals.customerReturns).toBe(2);
    expect(a.totals.customerReturnRatePct).toBe(100);
    expect(a.totals.outsideOrders).toBe(1);
    expect(a.notes.join(" ")).toMatch(/aren't in the uploaded orders/);
  });

  it("still shows returns when a marketplace has no orders report", () => {
    const a = analyseReturns({ orders: [], items: [], returns: [ret("X", "rto")], products: [] });
    expect(a.byMarketplace[0]).toMatchObject({ rto: 1, rtoRatePct: null, hasOrders: false });
    expect(a.notes[0]).toMatch(/No Amazon orders report/);
  });

  it("accepts the shape Claude must return", () => {
    const ok = returnsReportSchema.safeParse({
      headline: "x",
      summary: [],
      customer_returns: [],
      rto: [],
      actions: [{ problem: "rto", target: "COD", action: "verify_cod_orders", urgency: "this_week", note: "y" }],
      risks: [],
      data_gaps: [],
    });
    expect(ok.success).toBe(true);
  });
});
