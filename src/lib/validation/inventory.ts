import { z } from "zod";
import { SALES_CHANNELS, SETTING_LIMITS, STOCK_SOURCES } from "@/lib/domain/inventory";
import { MAX_SALES_LINES, MAX_STOCK_LINES } from "@/lib/domain/inventory-sheet";

const sku = z
  .string()
  .trim()
  .min(1, "SKU is missing")
  .max(64, "SKU is too long")
  .transform((s) => s.toUpperCase());
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must look like 2026-12-11");
const count = (label: string) => z.number({ error: `${label} must be a number` }).int(`${label} must be a whole number`).min(0, `${label} can't be negative`).max(10_000_000);
const optionalCount = (label: string) => count(label).nullable();
const fileName = z.string().trim().min(1).max(200);

const days = (key: keyof typeof SETTING_LIMITS) => {
  const { min, max, label } = SETTING_LIMITS[key];
  return z.coerce
    .number({ error: `${label} must be a number` })
    .int(`${label} must be whole days`)
    .min(min, `${label} must be at least ${min} days`)
    .max(max, `${label} can be at most ${max} days`);
};

export const inventorySettingsSchema = z.object({
  brand_id: z.uuid({ error: "Invalid brand" }),
  leadTimeDays: days("leadTimeDays"),
  safetyDays: days("safetyDays"),
  orderCoverDays: days("orderCoverDays"),
  overstockDays: days("overstockDays"),
  marketplaceCoverDays: days("marketplaceCoverDays"),
  transferDays: days("transferDays"),
});
export type InventorySettingsInput = z.infer<typeof inventorySettingsSchema>;

export const stockLineSchema = z.object({
  location: z.string().trim().max(120).nullable(),
  sku,
  name: z.string().trim().max(300).nullable(),
  available: count("Available"),
  inbound: count("Inbound"),
  reserved: count("Reserved"),
  unsellable: count("Unsellable"),
  age_0_90: optionalCount("Age 0-90"),
  age_91_180: optionalCount("Age 91-180"),
  age_181_365: optionalCount("Age 181-365"),
  age_365_plus: optionalCount("Age 365+"),
  received_on: isoDate.nullable(),
  book_qty: optionalCount("System quantity"),
  counted_qty: optionalCount("Counted quantity"),
  unit_cost: z.number().min(0).max(9_999_999).nullable(),
  lead_time_days: z.number().int().min(0).max(365).nullable(),
  moq: z.number().int().min(1).max(1_000_000).nullable(),
});

export const importStockSchema = z.object({
  brand_id: z.uuid({ error: "Invalid brand" }),
  source: z.enum(STOCK_SOURCES),
  file_name: fileName,
  as_of: isoDate.nullable(),
  lines: z.array(stockLineSchema).min(1, "The file has no stock lines.").max(MAX_STOCK_LINES, `At most ${MAX_STOCK_LINES} stock lines per file.`),
});
export type ImportStockInput = z.infer<typeof importStockSchema>;

/** Sales lines travel as [sku, channel, date, units] to keep big files small. */
export const importSalesSchema = z.object({
  brand_id: z.uuid({ error: "Invalid brand" }),
  channel: z.enum([...SALES_CHANNELS, "mixed"]),
  file_name: fileName,
  lines: z
    .array(z.tuple([sku, z.enum(SALES_CHANNELS), isoDate, count("Units")]))
    .min(1, "The file has no sales lines.")
    .max(MAX_SALES_LINES, `At most ${MAX_SALES_LINES.toLocaleString("en-IN")} sales lines per file. Upload a shorter period or weekly totals.`),
});
export type ImportSalesInput = z.infer<typeof importSalesSchema>;
