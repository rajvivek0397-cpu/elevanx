import { z } from "zod";
import { MAX_IMPORT_ROWS } from "@/lib/domain/constants";
import { emptyToUndefined, priceSchema } from "./shared";

export const skuSchema = z
  .string()
  .trim()
  .min(1, "SKU is required")
  .max(64, "SKU must be 64 characters or fewer")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._\-/]*$/, "SKU can use letters, numbers, . _ - /");

const productFields = {
  sku: skuSchema,
  name: z.string().trim().min(1, "Product name is required").max(200),
  category: z.preprocess(emptyToUndefined, z.string().trim().max(80).optional()),
  mrp: priceSchema("MRP"),
  selling_price: priceSchema("Selling price"),
};

const withinMrp = <T extends { mrp: number; selling_price: number }>(p: T) => p.selling_price <= p.mrp;
const withinMrpError = { error: "Selling price cannot be more than MRP", path: ["selling_price"] };

/** One product row, as typed in the form or read from a CSV. */
export const productRowSchema = z.object(productFields).refine(withinMrp, withinMrpError);
export type ProductRow = z.infer<typeof productRowSchema>;

export const productInputSchema = z
  .object({ brand_id: z.uuid({ error: "Choose a brand" }), ...productFields })
  .refine(withinMrp, withinMrpError);
export type ProductInput = z.infer<typeof productInputSchema>;

export const productImportSchema = z.object({
  brand_id: z.uuid({ error: "Choose a brand" }),
  file_name: z.string().trim().min(1).max(255),
  // Rows are re-validated one by one on the server; this only bounds the payload.
  rows: z.array(z.record(z.string(), z.unknown())).min(1, "The file has no rows").max(MAX_IMPORT_ROWS),
});

export const productFilterSchema = z.object({
  q: z.preprocess(emptyToUndefined, z.string().trim().max(64).optional()),
  category: z.preprocess(emptyToUndefined, z.string().trim().max(80).optional()),
  brand: z.preprocess(emptyToUndefined, z.uuid().optional()).catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});
export type ProductFilter = z.infer<typeof productFilterSchema>;
