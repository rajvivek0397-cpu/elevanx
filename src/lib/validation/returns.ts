import { z } from "zod";
import { MARKETPLACES } from "@/lib/domain/marketplace-report";
import { ITEM_STATUSES, MAX_ORDER_LINES, MAX_RETURN_LINES, PAYMENT_METHODS, REASON_CATEGORIES, RETURN_STATUSES, RETURN_TYPES } from "@/lib/domain/returns";

const sku = z
  .string()
  .trim()
  .min(1, "SKU is missing")
  .max(64, "SKU is too long")
  .transform((s) => s.toUpperCase());
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must look like 2026-12-11");
const orderId = z.string().trim().min(1, "Order ID is missing").max(80, "Order ID is too long");
const text = (max: number) => z.string().trim().max(max).nullable();
const rupees = z.number().min(0).max(9_999_999_999).nullable();
const pincode = z
  .string()
  .regex(/^[1-9]\d{5}$/, "Pincode must have 6 digits")
  .nullable();

export const orderLineSchema = z.object({
  marketplace_order_id: orderId,
  order_date: isoDate.nullable(),
  order_status: text(80),
  payment_method: z.enum(PAYMENT_METHODS),
  customer_pincode: pincode,
  customer_city: text(80),
  customer_state: text(80),
  courier_partner: text(80),
  fulfilment_channel: text(40),
  sku,
  quantity: z.number().int().min(0).max(100_000),
  item_value: rupees,
  item_status: z.enum(ITEM_STATUSES),
});
export type OrderLineInput = z.infer<typeof orderLineSchema>;

export const returnLineSchema = z.object({
  marketplace_order_id: orderId,
  marketplace_return_id: text(80),
  sku,
  return_type: z.enum(RETURN_TYPES),
  return_reason: text(300),
  reason_category: z.enum(REASON_CATEGORIES),
  quantity: z.number().int().min(1).max(100_000),
  order_value: rupees,
  return_status: z.enum(RETURN_STATUSES),
  payment_method: z.enum(PAYMENT_METHODS),
  courier_partner: text(80),
  customer_pincode: pincode,
  return_date: isoDate.nullable(),
});
export type ReturnLineInput = z.infer<typeof returnLineSchema>;

/** Order lines sent with a sales upload (only for files with order IDs). */
export const orderLinesSchema = z.array(orderLineSchema).max(MAX_ORDER_LINES, `At most ${MAX_ORDER_LINES} order lines per file.`);

export const importReturnsReportSchema = z
  .object({
    brand_id: z.uuid({ error: "Invalid brand" }),
    marketplace: z.enum(MARKETPLACES),
    file_name: z.string().trim().min(1).max(200),
    period_start: isoDate,
    period_end: isoDate,
    lines: z.array(returnLineSchema).min(1, "The file has no returns.").max(MAX_RETURN_LINES, `At most ${MAX_RETURN_LINES} returns per file.`),
  })
  .refine((v) => v.period_start <= v.period_end, { message: "The start date must be on or before the end date.", path: ["period_start"] });
export type ImportReturnsReportInput = z.infer<typeof importReturnsReportSchema>;

/** What Claude returns for the Returns & RTO report (see src/lib/ai/returns.ts). */
export const returnsReportSchema = z.object({
  headline: z.string().describe("One sentence: how much returns and RTO are costing the brand and the single most important fix"),
  summary: z.array(z.string()).describe("3 to 5 key findings, each one sentence with the numbers given. Keep customer returns and RTO apart."),
  customer_returns: z.array(z.string()).describe("1 to 4 findings about customer returns only (delivered, then sent back): which SKUs and reasons"),
  rto: z.array(z.string()).describe("1 to 4 findings about RTO only (never delivered): COD vs prepaid, pincodes, couriers"),
  actions: z
    .array(
      z.object({
        problem: z.enum(["customer_return", "rto", "both"]),
        target: z.string().describe("The SKU, pincode, courier, payment method or marketplace this is about, exactly as given"),
        action: z.enum([
          "fix_listing",
          "improve_packaging",
          "quality_check",
          "fix_picking",
          "update_size_guide",
          "verify_cod_orders",
          "limit_cod",
          "push_prepaid",
          "block_pincode",
          "change_courier",
          "fix_address_capture",
          "claim_reimbursement",
          "investigate",
          "add_data",
        ]),
        urgency: z.enum(["today", "this_week", "this_month"]),
        note: z.string().describe("One or two sentences: what to do and why, quoting the given numbers only"),
      }),
    )
    .describe("Up to 12 actions, the biggest money lost first"),
  risks: z.array(z.string()).describe("0 to 4 risks: e.g. small numbers, returns still in transit, account health"),
  data_gaps: z.array(z.string()).describe("Missing reports or columns that limit this report. Empty if none."),
});
export type ReturnsReport = z.infer<typeof returnsReportSchema>;
