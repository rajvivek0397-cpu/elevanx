// Returns & RTO Intelligence: reading order and returns reports, and the
// numbers the agent works with. Plain code, pure, so the browser can preview
// a file and the server re-checks everything.
//
// Two different problems are kept apart everywhere:
// - customer return: the order was delivered, then the customer sent it back
// - RTO (return to origin): dispatched but never delivered, came back to the
//   seller (refused at the door, wrong address, customer not reachable...)

import { normalizeSku } from "./format";
import { parseNumber } from "./product-intelligence";
import { dateFrom } from "./pricing-sheet";
import { cellText, findHeader, type Marketplace } from "./marketplace-report";

export const RETURN_TYPES = ["customer_return", "rto"] as const;
export type ReturnType = (typeof RETURN_TYPES)[number];
export const RETURN_TYPE_LABELS: Record<ReturnType, string> = { customer_return: "Customer return", rto: "RTO" };

export const RETURN_STATUSES = ["requested", "in_transit", "received", "closed"] as const;
export type ReturnStatus = (typeof RETURN_STATUSES)[number];
export const RETURN_STATUS_LABELS: Record<ReturnStatus, string> = { requested: "Requested", in_transit: "In transit", received: "Received", closed: "Closed" };

export const PAYMENT_METHODS = ["cod", "prepaid", "unknown"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_LABELS: Record<PaymentMethod, string> = { cod: "Cash on delivery", prepaid: "Prepaid", unknown: "Not in the report" };

export const ITEM_STATUSES = ["pending", "shipped", "delivered", "cancelled", "returned", "rto"] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const REASON_CATEGORIES = [
  "damaged",
  "defective",
  "wrong_item",
  "not_as_described",
  "quality",
  "size_fit",
  "no_longer_needed",
  "late_delivery",
  "customer_refused",
  "address_issue",
  "customer_unavailable",
  "other",
  "unknown",
] as const;
export type ReasonCategory = (typeof REASON_CATEGORIES)[number];
export const REASON_LABELS: Record<ReasonCategory, string> = {
  damaged: "Damaged",
  defective: "Defective / not working",
  wrong_item: "Wrong item sent",
  not_as_described: "Not as described",
  quality: "Quality not as expected",
  size_fit: "Size or fit",
  no_longer_needed: "No longer needed",
  late_delivery: "Late delivery",
  customer_refused: "Refused at delivery",
  address_issue: "Wrong or incomplete address",
  customer_unavailable: "Customer not reachable",
  other: "Other",
  unknown: "No reason given",
};

/** Cost assumptions for "money lost". Shown on the page, so they are never hidden. */
export const LOSS_ASSUMPTIONS = {
  /** Forward and return shipping for an undelivered order, per unit. */
  rtoShippingPerUnit: 120,
  /** Forward shipping and reverse pick-up for a customer return, per unit. */
  customerReturnShippingPerUnit: 100,
  /** Damaged or defective returns usually can't be sold as new: their value is counted as lost. */
  writeOffReasons: ["damaged", "defective"] as ReasonCategory[],
};

export const MAX_ORDER_LINES = 50000;
export const MAX_RETURN_LINES = 20000;

// ---------------------------------------------------------------------------
// Classifying the marketplaces' own words
// ---------------------------------------------------------------------------

const RTO_WORDS = /\brto\b|courier.?return|return.?to.?origin|returned.?to.?seller|undeliver|not.?deliver|failed.?deliver|delivery.?fail|rejected.?by.?customer|refused|\brts\b|return.?to.?sender/i;

/** RTO or customer return, from the report's return type, status or reason. */
export function returnTypeFrom(...texts: string[]): ReturnType {
  return texts.some((t) => RTO_WORDS.test(t)) ? "rto" : "customer_return";
}

export function reasonCategory(raw: string, type: ReturnType): ReasonCategory {
  const s = raw.toLowerCase().replace(/[_-]+/g, " ");
  if (!s.trim()) return "unknown";
  if (/refus|reject|not accept|did ?n.?t (want|accept)|cod (decline|not)/.test(s)) return "customer_refused";
  if (/address|pincode|pin code|location|unservic|out of (delivery|service)/.test(s)) return "address_issue";
  if (/not (available|reachable|contactable|responding)|unreachable|door lock|no response|customer unavailable|unavailable/.test(s)) return "customer_unavailable";
  if (/damag|broken|dent|leak|crack|scratch|torn/.test(s)) return "damaged";
  if (/defect|not working|doesn.?t work|stopped working|malfunction|faulty|missing (part|accessor)/.test(s)) return "defective";
  if (/wrong|different (item|product)|incorrect (item|product)|mismatch/.test(s)) return "wrong_item";
  if (/not as described|description|differ|not match|colou?r|image|picture/.test(s)) return "not_as_described";
  if (/quality|cheap|poor|material/.test(s)) return "quality";
  if (/size|fit|small|large|big/.test(s)) return "size_fit";
  if (/late|delay|took too long|arrived too/.test(s)) return "late_delivery";
  if (/no longer|unwanted|changed? (my )?mind|ordered by mistake|mistake|better price|not needed|don.?t need|accidental/.test(s)) return "no_longer_needed";
  if (type === "rto" && /undeliver|rto|courier|return to origin/.test(s)) return "unknown";
  return "other";
}

export function returnStatusFrom(raw: string, closedOn: string | null): ReturnStatus {
  const s = raw.toLowerCase().replace(/[_-]+/g, " ");
  if (/complet|closed|refund|reimburs|resolved|replaced|disposed|sellable|restock|returned to inventory|unit returned/.test(s)) return "closed";
  if (/receiv|delivered|returned to seller|reached|arrived|accepted/.test(s)) return "received";
  if (/transit|pick ?up|picked|out for|shipped|dispatch|on the way|approved|authori/.test(s)) return "in_transit";
  if (!s.trim() && closedOn) return "received";
  return "requested";
}

export function paymentFrom(raw: string): PaymentMethod {
  const s = raw.toLowerCase().trim();
  if (!s) return "unknown";
  if (/\bcod\b|cash|pay on delivery|postpaid|^true$|^yes$|^1$/.test(s)) return "cod";
  if (/prepaid|paid|online|card|upi|net ?bank|wallet|emi|other|^false$|^no$|^0$/.test(s)) return "prepaid";
  return "unknown";
}

export function pincodeFrom(raw: string): string | null {
  const m = raw.replace(/\s+/g, "").match(/^([1-9]\d{5})(?:\.0+)?(?:-\d+)?$/);
  return m ? m[1] : null;
}

export function itemStatusFrom(raw: string): ItemStatus {
  const s = raw.toLowerCase();
  if (RTO_WORDS.test(s)) return "rto";
  if (/return/.test(s)) return "returned";
  if (/cancel/.test(s)) return "cancelled";
  if (/deliver/.test(s)) return "delivered";
  if (/pending|unshipped|approved|packed|ready|^new$|created|placed|to dispatch|label/.test(s)) return "pending";
  return "shipped";
}

const tidy = (v: string, max: number) => v.replace(/\s+/g, " ").trim().slice(0, max) || null;

// ---------------------------------------------------------------------------
// Orders reports (Amazon orders report, Flipkart orders report)
// ---------------------------------------------------------------------------

const SKU = ["sku", "sellersku", "merchantsku", "msku", "skuid", "sellerskuid", "skucode", "itemsku", "yoursku"];
const LISTING_ID = ["asin", "childasin", "fsn", "flipkartserialnumber", "productid"];
const ORDER_ID = ["amazonorderid", "orderid", "orderno", "ordernumber", "marketplaceorderid"];
const ORDER_ITEM_ID = ["orderitemid", "orderitemno"];
const PINCODE = ["shippostalcode", "pincode", "customerpincode", "deliverypincode", "shippingpincode", "shippincode", "postalcode", "zipcode", "zip", "buyerpincode", "destinationpincode"];
const COURIER = ["carrier", "courier", "courierpartner", "couriername", "logisticspartner", "shippingprovider", "shipmentprovider", "deliverypartner", "logistics", "shippingcarrier", "returncarrier", "lsp"];
const PAYMENT = ["paymentmethod", "paymentmode", "paymenttype", "ordertype", "paymentmethoddetails", "iscod", "cod", "modeofpayment"];

const ORDER_COLUMNS = {
  order_id: ORDER_ID,
  order_item_id: ORDER_ITEM_ID,
  sku: SKU,
  listing_id: LISTING_ID,
  date: ["purchasedate", "orderdate", "orderedon", "orderdatetime", "date", "orderplacedon"],
  status: ["orderitemstatus", "orderstatus", "itemstatus", "orderstate", "status", "shipmentstatus"],
  quantity: ["quantity", "qty", "itemquantity", "quantitypurchased", "units", "unitsordered", "quantityordered"],
  value: ["itemprice", "invoiceamount", "finalinvoiceamount", "ordervalue", "itemtotal", "totalamount", "sales", "gmv", "amount"],
  unit_price: ["sellingpriceperitem", "sellingprice", "priceperunit", "unitprice", "finalsellingprice", "price"],
  payment: PAYMENT,
  pincode: PINCODE,
  city: ["shipcity", "city", "customercity", "deliverycity", "shippingcity", "buyercity"],
  state: ["shipstate", "customerstate", "deliverystate", "shippingstate", "buyerstate", "statename"],
  courier: COURIER,
  channel: ["fulfillmentchannel", "fulfilmentchannel", "fulfilmenttype", "fulfillmenttype", "dispatchtype"],
} as const;
type OrderColumn = keyof typeof ORDER_COLUMNS;

/** One SKU in one order, as read from an orders report. */
export type SheetOrderLine = {
  marketplace_order_id: string;
  order_date: string | null;
  order_status: string | null;
  payment_method: PaymentMethod;
  customer_pincode: string | null;
  customer_city: string | null;
  customer_state: string | null;
  courier_partner: string | null;
  fulfilment_channel: string | null;
  sku: string;
  quantity: number;
  item_value: number | null;
  item_status: ItemStatus;
};

export type OrdersSheet = {
  lines: SheetOrderLine[];
  found: { payment: boolean; pincode: boolean; courier: boolean; value: boolean };
};

/** Flipkart reports key everything by order item ID; Amazon by the order ID. */
function orderKey(marketplace: Marketplace, orderId: string, itemId: string) {
  const key = marketplace === "flipkart" ? itemId || orderId : orderId || itemId;
  return key.replace(/^'+/, "").trim().slice(0, 80);
}

const money = (v: unknown) => {
  if (cellText(v) === "") return null;
  const n = parseNumber(v);
  return n === undefined || n < 0 || n >= 1e10 ? null : Math.round(n * 100) / 100;
};

/**
 * Order-level lines from an orders report, for the Returns & RTO agent. Empty
 * when the file has no order ID column (an Amazon Business Report, for
 * example). Problem rows are skipped quietly: the sales part of the upload
 * already lists them.
 */
export function readOrderLines(grid: unknown[][], marketplace: Marketplace): OrdersSheet {
  const found = { payment: false, pincode: false, courier: false, value: false };
  const header = findHeader(grid, ORDER_COLUMNS, (m) => (m.order_id !== undefined || m.order_item_id !== undefined) && (m.sku !== undefined || m.listing_id !== undefined));
  if (!header) return { lines: [], found };
  const cols = header.map;
  found.payment = cols.payment !== undefined;
  found.pincode = cols.pincode !== undefined;
  found.courier = cols.courier !== undefined;
  found.value = cols.value !== undefined || cols.unit_price !== undefined;
  const text = (row: unknown[], c: OrderColumn) => (cols[c] === undefined ? "" : cellText(row[cols[c]!]));
  const merged = new Map<string, SheetOrderLine>();

  for (const row of grid.slice(header.index + 1)) {
    if (!row.some((c) => cellText(c) !== "")) continue;
    const id = orderKey(marketplace, text(row, "order_id"), text(row, "order_item_id"));
    const sku = normalizeSku(text(row, "sku") || text(row, "listing_id"));
    if (!id || !sku || sku.length > 64) continue;
    const q = cols.quantity === undefined ? 1 : parseNumber(row[cols.quantity]);
    if (q === undefined || !Number.isInteger(q) || q < 0 || q > 100000) continue;
    let value: number | null = null;
    if (text(row, "value") !== "") value = money(row[cols.value!]);
    else if (text(row, "unit_price") !== "") {
      const p = money(row[cols.unit_price!]);
      value = p === null ? null : Math.round(p * q * 100) / 100;
    }
    const status = text(row, "status");
    const key = `${id}|${sku}`;
    const prev = merged.get(key);
    if (prev) {
      // Amazon can split one SKU of an order over two lines.
      prev.quantity = Math.min(100000, prev.quantity + q);
      if (value !== null) prev.item_value = Math.round(((prev.item_value ?? 0) + value) * 100) / 100;
      continue;
    }
    merged.set(key, {
      marketplace_order_id: id,
      order_date: cols.date === undefined ? null : (dateFrom(row[cols.date]) ?? dateFrom(text(row, "date").slice(0, 10))),
      order_status: tidy(status, 80),
      payment_method: paymentFrom(text(row, "payment")),
      customer_pincode: pincodeFrom(text(row, "pincode")),
      customer_city: tidy(text(row, "city"), 80),
      customer_state: tidy(text(row, "state"), 80),
      courier_partner: tidy(text(row, "courier"), 80),
      fulfilment_channel: tidy(text(row, "channel"), 40),
      sku,
      quantity: q,
      item_value: value,
      item_status: itemStatusFrom(status),
    });
  }
  return { lines: [...merged.values()].slice(0, MAX_ORDER_LINES), found };
}

// ---------------------------------------------------------------------------
// Returns reports (Amazon customer returns, Flipkart returns / RTO)
// ---------------------------------------------------------------------------

const RETURN_COLUMNS = {
  order_id: ORDER_ID,
  order_item_id: ORDER_ITEM_ID,
  return_id: ["returnid", "amazonrmaid", "rmaid", "returnrequestid", "merchantrmaid", "licenseplatenumber"],
  sku: SKU,
  listing_id: LISTING_ID,
  type: ["returntype", "typeofreturn", "returnkind"],
  reason: ["returnreason", "reason", "returnreasondescription", "detailedreason"],
  sub_reason: ["returnsubreason", "subreason", "customercomments", "comments", "customercomment"],
  status: ["returnstatus", "returnrequeststatus", "status", "detaileddisposition", "resolution", "returnstate"],
  quantity: ["returnquantity", "quantity", "qty", "returnedquantity", "units"],
  value: ["orderamount", "refundamount", "returnvalue", "ordervalue", "itemprice", "amount", "sellingprice", "invoiceamount"],
  date: ["returndate", "returnrequestdate", "returnrequesteddate", "returncreateddate", "returninitiateddate", "returnapprovaldate", "createdon", "date"],
  closed_date: ["returndeliverydate", "returncompleteddate", "returncompletiondate", "completeddate", "receiveddate", "returnreceiveddate"],
  payment: PAYMENT,
  pincode: PINCODE,
  courier: COURIER,
} as const;
type ReturnColumn = keyof typeof RETURN_COLUMNS;

export type SheetReturnLine = {
  marketplace_order_id: string;
  marketplace_return_id: string | null;
  sku: string;
  return_type: ReturnType;
  return_reason: string | null;
  reason_category: ReasonCategory;
  quantity: number;
  order_value: number | null;
  return_status: ReturnStatus;
  payment_method: PaymentMethod;
  courier_partner: string | null;
  customer_pincode: string | null;
  return_date: string | null;
};

export type ReturnsSheet = {
  lines: SheetReturnLine[];
  periodStart: string | null;
  periodEnd: string | null;
  problems: string[];
  found: { type: boolean; reason: boolean; value: boolean; courier: boolean; pincode: boolean; dates: boolean };
};

export function readReturnsSheet(grid: unknown[][], marketplace: Marketplace): ReturnsSheet {
  const found = { type: false, reason: false, value: false, courier: false, pincode: false, dates: false };
  const header = findHeader(grid, RETURN_COLUMNS, (m) => (m.order_id !== undefined || m.order_item_id !== undefined) && (m.sku !== undefined || m.listing_id !== undefined));
  if (!header) {
    return { lines: [], periodStart: null, periodEnd: null, problems: ['Couldn\'t find an "Order ID" column and a "SKU" (or ASIN/FSN) column in the first 10 rows.'], found };
  }
  const cols = header.map;
  found.type = cols.type !== undefined;
  found.reason = cols.reason !== undefined;
  found.value = cols.value !== undefined;
  found.courier = cols.courier !== undefined;
  found.pincode = cols.pincode !== undefined;
  found.dates = cols.date !== undefined;
  const text = (row: unknown[], c: ReturnColumn) => (cols[c] === undefined ? "" : cellText(row[cols[c]!]));
  const problems: string[] = [];
  const merged = new Map<string, SheetReturnLine>();
  const dates: string[] = [];

  grid.slice(header.index + 1).forEach((row, offset) => {
    if (!row.some((c) => cellText(c) !== "")) return;
    const line = header.index + offset + 2;
    const id = orderKey(marketplace, text(row, "order_id"), text(row, "order_item_id"));
    if (!id) return problems.push(`Line ${line}: no order ID.`);
    const sku = normalizeSku(text(row, "sku") || text(row, "listing_id"));
    if (!sku) return problems.push(`Line ${line}: no SKU or ASIN/FSN.`);
    if (sku.length > 64) return problems.push(`Line ${line}: SKU is longer than 64 characters.`);
    const q = cols.quantity === undefined || text(row, "quantity") === "" ? 1 : parseNumber(row[cols.quantity]);
    if (q === undefined || !Number.isInteger(q) || q < 1 || q > 100000) return problems.push(`Line ${line}: quantity must be a whole number of 1 or more.`);
    const status = text(row, "status");
    // Cancelled return requests never came back: skip them.
    if (/cancel|withdrawn|rejected by seller/i.test(status)) return;
    const reason = [text(row, "reason"), text(row, "sub_reason")].filter(Boolean).join(": ");
    const type = returnTypeFrom(text(row, "type"), status, reason);
    const day = cols.date === undefined ? null : (dateFrom(row[cols.date]) ?? dateFrom(text(row, "date").slice(0, 10)));
    const closedOn = cols.closed_date === undefined ? null : (dateFrom(row[cols.closed_date]) ?? dateFrom(text(row, "closed_date").slice(0, 10)));
    if (day) dates.push(day);
    const key = `${id}|${sku}`;
    const prev = merged.get(key);
    if (prev) {
      // One row per unit (Amazon FBA returns): add them up.
      prev.quantity = Math.min(100000, prev.quantity + q);
      const v = money(row[cols.value ?? -1]);
      if (v !== null) prev.order_value = Math.round(((prev.order_value ?? 0) + v) * 100) / 100;
      return;
    }
    merged.set(key, {
      marketplace_order_id: id,
      marketplace_return_id: tidy(text(row, "return_id"), 80),
      sku,
      return_type: type,
      return_reason: tidy(reason, 300),
      reason_category: reasonCategory(reason, type),
      quantity: q,
      order_value: cols.value === undefined ? null : money(row[cols.value]),
      return_status: returnStatusFrom(status, closedOn),
      payment_method: paymentFrom(text(row, "payment")),
      courier_partner: tidy(text(row, "courier"), 80),
      customer_pincode: pincodeFrom(text(row, "pincode")),
      return_date: day ?? closedOn,
    });
  });
  dates.sort();
  return { lines: [...merged.values()], periodStart: dates[0] ?? null, periodEnd: dates[dates.length - 1] ?? null, problems, found };
}

/** Returned and RTO lines found in an orders report (e.g. Amazon "Shipped - Returned to Seller", Flipkart "RETURNED"). */
export function returnsFromOrders(lines: SheetOrderLine[]): SheetReturnLine[] {
  return lines
    .filter((l) => (l.item_status === "returned" || l.item_status === "rto") && l.quantity > 0)
    .map((l) => {
      const type: ReturnType = l.item_status === "rto" ? "rto" : "customer_return";
      return {
        marketplace_order_id: l.marketplace_order_id,
        marketplace_return_id: null,
        sku: l.sku,
        return_type: type,
        return_reason: null,
        reason_category: "unknown" as const,
        quantity: l.quantity,
        order_value: l.item_value,
        return_status: returnStatusFrom(l.order_status ?? "", null) === "requested" && /returned|rto/i.test(l.order_status ?? "") ? "received" : returnStatusFrom(l.order_status ?? "", null),
        payment_method: l.payment_method,
        courier_partner: l.courier_partner,
        customer_pincode: l.customer_pincode,
        return_date: null,
      };
    });
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

export type AnalysisOrder = {
  id: string;
  marketplace: Marketplace;
  marketplace_order_id: string;
  order_date: string | null;
  payment_method: PaymentMethod;
  customer_pincode: string | null;
  customer_city: string | null;
  courier_partner: string | null;
};
export type AnalysisItem = { order_id: string; sku: string; quantity: number; item_value: number | null; item_status: ItemStatus };
export type AnalysisReturn = {
  marketplace: Marketplace;
  marketplace_order_id: string;
  sku: string;
  return_type: ReturnType;
  reason_category: ReasonCategory;
  return_reason: string | null;
  quantity: number;
  order_value: number | null;
  return_status: ReturnStatus;
  payment_method: PaymentMethod;
  courier_partner: string | null;
  customer_pincode: string | null;
  return_date: string | null;
  source: "returns_report" | "orders_report";
};
export type AnalysisProduct = { sku: string; name: string; selling_price: number | null };

export type ReturnsRow = {
  key: string;
  label: string;
  /** Units dispatched (not pending or cancelled) in the uploaded orders. */
  shipped: number;
  customerReturns: number;
  rto: number;
  customerReturnRatePct: number | null;
  rtoRatePct: number | null;
  returnRatePct: number | null;
  /** Sales value of the returned units. */
  valueReturned: number;
  /** Estimated money lost: shipping both ways, plus damaged or defective stock. */
  moneyLost: number;
  /** Fewer than 20 units shipped: a rate here can swing a lot. */
  lowVolume: boolean;
};

export type SkuFlag = "high_returns" | "high_rto" | "damage" | "wrong_item" | "not_as_described" | "quality";
export const SKU_FLAG_LABELS: Record<SkuFlag, string> = {
  high_returns: "High customer returns",
  high_rto: "High RTO",
  damage: "Damaged in transit",
  wrong_item: "Wrong item sent",
  not_as_described: "Listing mismatch",
  quality: "Quality complaints",
};

export type SkuRow = ReturnsRow & { name: string | null; topReason: ReasonCategory | null; flags: SkuFlag[] };

export type ReturnsAnalysis = {
  period: { from: string | null; to: string | null; returnsFrom: string | null; returnsTo: string | null };
  totals: ReturnsRow & { orders: number; cancelledUnits: number; openReturns: number; openValue: number; outsideOrders: number; shippingCost: number; writeOff: number };
  byMarketplace: (ReturnsRow & { hasOrders: boolean; hasReturnsReport: boolean })[];
  bySku: SkuRow[];
  byPayment: ReturnsRow[];
  byPincode: (ReturnsRow & { city: string | null })[];
  byCourier: ReturnsRow[];
  reasons: { type: ReturnType; category: ReasonCategory; units: number; value: number; sharePct: number }[];
  counts: { skus: number; highReturns: number; highRto: number };
  notes: string[];
};

/** At or above these the agent calls a rate high. */
export const HIGH_CUSTOMER_RETURN_PCT = 10;
export const HIGH_RTO_PCT = 15;
const MIN_VOLUME = 20;

const round1 = (n: number) => Math.round(n * 10) / 10;
const round2 = (n: number) => Math.round(n * 100) / 100;
const rate = (part: number, whole: number) => (whole > 0 ? round1((part / whole) * 100) : null);

type Acc = { shipped: number; customerReturns: number; rto: number; valueReturned: number; moneyLost: number };
const emptyAcc = (): Acc => ({ shipped: 0, customerReturns: 0, rto: 0, valueReturned: 0, moneyLost: 0 });
const finish = (key: string, label: string, a: Acc): ReturnsRow => ({
  key,
  label,
  shipped: a.shipped,
  customerReturns: a.customerReturns,
  rto: a.rto,
  customerReturnRatePct: rate(a.customerReturns, a.shipped),
  rtoRatePct: rate(a.rto, a.shipped),
  returnRatePct: rate(a.customerReturns + a.rto, a.shipped),
  valueReturned: round2(a.valueReturned),
  moneyLost: round2(a.moneyLost),
  lowVolume: a.shipped < MIN_VOLUME,
});

const MK_LABEL: Record<Marketplace, string> = { amazon: "Amazon", flipkart: "Flipkart" };

export function analyseReturns(input: { orders: AnalysisOrder[]; items: AnalysisItem[]; returns: AnalysisReturn[]; products: AnalysisProduct[] }): ReturnsAnalysis {
  const orderById = new Map(input.orders.map((o) => [o.id, o]));
  const orderByKey = new Map(input.orders.map((o) => [`${o.marketplace}|${o.marketplace_order_id}`, o]));
  const productBySku = new Map(input.products.map((p) => [normalizeSku(p.sku), p]));
  const marketsWithOrders = new Set(input.orders.map((o) => o.marketplace));
  const unitPrice = new Map<string, number>();

  const groups = { mk: new Map<string, Acc>(), sku: new Map<string, Acc>(), pay: new Map<string, Acc>(), pin: new Map<string, Acc>(), courier: new Map<string, Acc>() };
  const add = (m: Map<string, Acc>, k: string | null, f: (a: Acc) => void) => {
    if (!k) return;
    const a = m.get(k) ?? emptyAcc();
    f(a);
    m.set(k, a);
  };
  const total = emptyAcc();
  const pinCity = new Map<string, string>();
  let cancelledUnits = 0;
  const dates: string[] = [];

  for (const i of input.items) {
    const o = orderById.get(i.order_id);
    if (!o) continue;
    if (i.item_status === "cancelled") {
      cancelledUnits += i.quantity;
      continue;
    }
    if (i.item_status === "pending" || i.quantity <= 0) continue;
    if (o.order_date) dates.push(o.order_date);
    if (i.item_value !== null && i.quantity > 0) unitPrice.set(`${o.marketplace}|${o.marketplace_order_id}|${i.sku}`, i.item_value / i.quantity);
    const ship = (a: Acc) => (a.shipped += i.quantity);
    ship(total);
    add(groups.mk, o.marketplace, ship);
    add(groups.sku, i.sku, ship);
    add(groups.pay, o.payment_method, ship);
    add(groups.pin, o.customer_pincode, ship);
    add(groups.courier, o.courier_partner ? o.courier_partner.toUpperCase() : null, ship);
    if (o.customer_pincode && o.customer_city && !pinCity.has(o.customer_pincode)) pinCity.set(o.customer_pincode, o.customer_city);
  }

  const reasonAcc = new Map<string, { type: ReturnType; category: ReasonCategory; units: number; value: number }>();
  const skuReasons = new Map<string, Map<ReasonCategory, number>>();
  let outsideOrders = 0;
  let openReturns = 0;
  let openValue = 0;
  let shippingCost = 0;
  let writeOff = 0;
  const returnDates: string[] = [];
  const marketsWithReturnsReport = new Set<Marketplace>();

  for (const r of input.returns) {
    if (r.source === "returns_report") marketsWithReturnsReport.add(r.marketplace);
    if (r.return_date) returnDates.push(r.return_date);
    const o = orderByKey.get(`${r.marketplace}|${r.marketplace_order_id}`) ?? null;
    const perUnit = unitPrice.get(`${r.marketplace}|${r.marketplace_order_id}|${r.sku}`) ?? productBySku.get(r.sku)?.selling_price ?? null;
    const value = r.order_value ?? (perUnit !== null ? perUnit * r.quantity : 0);
    const shipping = r.quantity * (r.return_type === "rto" ? LOSS_ASSUMPTIONS.rtoShippingPerUnit : LOSS_ASSUMPTIONS.customerReturnShippingPerUnit);
    const lostStock = r.return_type === "customer_return" && LOSS_ASSUMPTIONS.writeOffReasons.includes(r.reason_category) ? value : 0;
    const lost = shipping + lostStock;
    shippingCost += shipping;
    writeOff += lostStock;
    if (r.return_status === "requested" || r.return_status === "in_transit") {
      openReturns += r.quantity;
      openValue += value;
    }
    const k = `${r.return_type}|${r.reason_category}`;
    const ra = reasonAcc.get(k) ?? { type: r.return_type, category: r.reason_category, units: 0, value: 0 };
    ra.units += r.quantity;
    ra.value += value;
    reasonAcc.set(k, ra);
    if (r.return_type === "customer_return") {
      const sr = skuReasons.get(r.sku) ?? new Map<ReasonCategory, number>();
      sr.set(r.reason_category, (sr.get(r.reason_category) ?? 0) + r.quantity);
      skuReasons.set(r.sku, sr);
    }

    const count = (a: Acc) => {
      if (r.return_type === "rto") a.rto += r.quantity;
      else a.customerReturns += r.quantity;
      a.valueReturned += value;
      a.moneyLost += lost;
    };
    // Rates only use returns whose order is in the uploaded orders, so they
    // compare like with like. A marketplace with no orders at all still shows
    // its returns (without a rate).
    const inRates = Boolean(o) || !marketsWithOrders.has(r.marketplace);
    if (!o && marketsWithOrders.has(r.marketplace)) outsideOrders += r.quantity;
    count(total);
    if (!inRates) continue;
    add(groups.mk, r.marketplace, count);
    add(groups.sku, r.sku, count);
    add(groups.pay, o?.payment_method && o.payment_method !== "unknown" ? o.payment_method : r.payment_method, count);
    add(groups.pin, r.customer_pincode ?? o?.customer_pincode ?? null, count);
    const courier = o?.courier_partner ?? r.courier_partner;
    add(groups.courier, courier ? courier.toUpperCase() : null, count);
  }
  // The totals' rate must use the same returns as the rows.
  const rateTotal: Acc = { ...total, customerReturns: 0, rto: 0 };
  for (const a of groups.mk.values()) {
    rateTotal.customerReturns += a.customerReturns;
    rateTotal.rto += a.rto;
  }
  const totalsRow = finish("all", "All marketplaces", rateTotal);

  const bySku: SkuRow[] = [...groups.sku.entries()].map(([sku, a]) => {
    const row = finish(sku, sku, a);
    const reasons = [...(skuReasons.get(sku)?.entries() ?? [])].filter(([c]) => c !== "unknown" && c !== "other").sort((x, y) => y[1] - x[1]);
    const share = (c: ReasonCategory) => (row.customerReturns > 0 ? (skuReasons.get(sku)?.get(c) ?? 0) / row.customerReturns : 0);
    const flags: SkuFlag[] = [];
    if (!row.lowVolume && (row.customerReturnRatePct ?? 0) >= HIGH_CUSTOMER_RETURN_PCT) flags.push("high_returns");
    if (!row.lowVolume && (row.rtoRatePct ?? 0) >= HIGH_RTO_PCT) flags.push("high_rto");
    if (row.customerReturns >= 2) {
      if (share("damaged") >= 0.3) flags.push("damage");
      if (share("wrong_item") >= 0.2) flags.push("wrong_item");
      if (share("not_as_described") >= 0.25) flags.push("not_as_described");
      if (share("quality") + share("defective") >= 0.3) flags.push("quality");
    }
    return { ...row, name: productBySku.get(sku)?.name ?? null, topReason: reasons[0]?.[0] ?? null, flags };
  });
  bySku.sort((a, b) => b.moneyLost - a.moneyLost || b.customerReturns + b.rto - (a.customerReturns + a.rto));

  const rows = (m: Map<string, Acc>, label: (k: string) => string) =>
    [...m.entries()].map(([k, a]) => finish(k, label(k), a)).sort((a, b) => b.rto + b.customerReturns - (a.rto + a.customerReturns) || b.shipped - a.shipped);

  const reasonsTotal = [...reasonAcc.values()].reduce((n, r) => n + r.units, 0);
  const reasons = [...reasonAcc.values()]
    .map((r) => ({ ...r, value: round2(r.value), sharePct: rate(r.units, reasonsTotal) ?? 0 }))
    .sort((a, b) => b.units - a.units);

  const markets = new Set<Marketplace>([...marketsWithOrders, ...input.returns.map((r) => r.marketplace)]);
  const byMarketplace = [...markets].sort().map((m) => ({
    ...finish(m, MK_LABEL[m], groups.mk.get(m) ?? emptyAcc()),
    hasOrders: marketsWithOrders.has(m),
    hasReturnsReport: marketsWithReturnsReport.has(m),
  }));

  const notes: string[] = [];
  for (const m of byMarketplace) {
    if (!m.hasOrders) notes.push(`No ${m.label} orders report yet: upload one so ${m.label} return and RTO rates can be worked out.`);
    if (!m.hasReturnsReport && m.hasOrders) notes.push(`No ${m.label} returns report yet: only returns marked in the orders report are counted, without reasons. Upload the ${m.label === "Amazon" ? "Amazon returns report" : "Flipkart returns report"} for reasons, status and courier.`);
  }
  if (input.orders.length && input.orders.every((o) => o.payment_method === "unknown")) notes.push("The orders reports have no payment method column, so COD and prepaid can't be compared.");
  if (input.orders.length && input.orders.every((o) => !o.customer_pincode)) notes.push("The orders reports have no pincode column, so RTO by pincode is missing.");
  if (input.orders.length && input.orders.every((o) => !o.courier_partner) && input.returns.every((r) => !r.courier_partner)) notes.push("No courier names in the reports, so RTO by courier is missing.");
  if (outsideOrders) notes.push(`${outsideOrders} returned units belong to orders that aren't in the uploaded orders reports (often older orders). They count in money lost but not in the rates.`);
  if (!input.orders.length && !input.returns.length) notes.push("Upload an Amazon or Flipkart orders report and a returns report under Brand audits → Marketplace reports.");

  dates.sort();
  returnDates.sort();
  return {
    period: { from: dates[0] ?? null, to: dates[dates.length - 1] ?? null, returnsFrom: returnDates[0] ?? null, returnsTo: returnDates[returnDates.length - 1] ?? null },
    totals: {
      ...totalsRow,
      customerReturns: total.customerReturns,
      rto: total.rto,
      valueReturned: round2(total.valueReturned),
      moneyLost: round2(total.moneyLost),
      orders: input.orders.length,
      cancelledUnits,
      openReturns,
      openValue: round2(openValue),
      outsideOrders,
      shippingCost: round2(shippingCost),
      writeOff: round2(writeOff),
    },
    byMarketplace,
    bySku,
    byPayment: rows(groups.pay, (k) => PAYMENT_LABELS[k as PaymentMethod] ?? k),
    byPincode: rows(groups.pin, (k) => k)
      .filter((r) => r.rto + r.customerReturns > 0)
      .slice(0, 25)
      .map((r) => ({ ...r, city: pinCity.get(r.key) ?? null })),
    byCourier: rows(groups.courier, (k) => k),
    reasons,
    counts: { skus: bySku.length, highReturns: bySku.filter((s) => s.flags.includes("high_returns")).length, highRto: bySku.filter((s) => s.flags.includes("high_rto")).length },
    notes,
  };
}
