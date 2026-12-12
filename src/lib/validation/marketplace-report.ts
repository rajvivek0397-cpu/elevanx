import { z } from "zod";
import { orderLinesSchema } from "./returns";
import { LISTING_STATUSES, MARKETPLACES, MAX_DAILY_LINES, MAX_LISTING_LINES, MAX_SALES_PERIOD_DAYS, MAX_SALES_REPORT_LINES, periodDays } from "@/lib/domain/marketplace-report";

const sku = z
  .string()
  .trim()
  .min(1, "SKU is missing")
  .max(64, "SKU is too long")
  .transform((s) => s.toUpperCase());
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must look like 2026-12-11");
const listingId = z.string().trim().max(40).nullable();
const title = z.string().trim().max(300).nullable();
const rupees = z.number().min(0).max(9_999_999_999).nullable();
const optionalCount = z.number().int().min(0).max(1_000_000_000).nullable();

export const listingLineSchema = z.object({
  sku,
  listing_id: listingId,
  title,
  price: rupees,
  mrp: rupees,
  quantity: z.number().int().min(0).max(10_000_000).nullable(),
  status: z.enum(LISTING_STATUSES),
  status_detail: z.string().trim().max(300).nullable(),
});

export const salesTotalSchema = z.object({
  sku,
  listing_id: listingId,
  title,
  units: z.number().int().min(0).max(100_000_000),
  revenue: rupees,
  sessions: optionalCount,
  page_views: optionalCount,
  buy_box_pct: z.number().min(0).max(100).nullable(),
});

export const importListingsSchema = z.object({
  brand_id: z.uuid({ error: "Invalid brand" }),
  marketplace: z.enum(MARKETPLACES),
  file_name: z.string().trim().min(1).max(200),
  lines: z.array(listingLineSchema).min(1, "The file has no listings.").max(MAX_LISTING_LINES, `At most ${MAX_LISTING_LINES} listings per file.`),
});
export type ImportListingsInput = z.infer<typeof importListingsSchema>;

export const dailySalesSchema = z.object({
  sku,
  day: isoDate,
  units: z.number().int().min(0).max(10_000_000),
  revenue: rupees,
  cancelled_units: z.number().int().min(0).max(10_000_000),
  returned_units: z.number().int().min(0).max(10_000_000),
});

export const importSalesReportSchema = z
  .object({
    brand_id: z.uuid({ error: "Invalid brand" }),
    marketplace: z.enum(MARKETPLACES),
    file_name: z.string().trim().min(1).max(200),
    period_start: isoDate,
    period_end: isoDate,
    lines: z.array(salesTotalSchema).min(1, "The file has no sales lines.").max(MAX_SALES_REPORT_LINES, `At most ${MAX_SALES_REPORT_LINES} SKUs per file.`),
    /** Day-by-day lines, only for files with order dates. */
    daily: z.array(dailySalesSchema).max(MAX_DAILY_LINES, `At most ${MAX_DAILY_LINES} day lines per file.`).default([]),
    /** One line per SKU per order, for the Returns & RTO agent. Only for files with order IDs. */
    orders: orderLinesSchema.default([]),
  })
  .refine((v) => v.period_start <= v.period_end, { message: "The start date must be on or before the end date.", path: ["period_start"] })
  .refine((v) => periodDays(v.period_start, v.period_end) <= MAX_SALES_PERIOD_DAYS, { message: "The report can cover at most one year.", path: ["period_end"] })
  // Weekly lines start on the Monday, which can be up to 6 days before the period.
  .refine((v) => v.daily.every((d) => periodDays(d.day, v.period_start) <= 7 && d.day <= v.period_end), { message: "A day in the file is outside the report's dates.", path: ["daily"] });
export type ImportSalesReportInput = z.infer<typeof importSalesReportSchema>;
