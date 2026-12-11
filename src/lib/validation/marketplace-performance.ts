import { z } from "zod";
import { MARKETPLACES } from "@/lib/domain/marketplace-report";
import { emptyToUndefined } from "./shared";

const optional = (label: string, min: number, max: number, opts: { int?: boolean; decimals?: number } = {}) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce
      .number({ error: `${label} must be a number` })
      .min(min, `${label} must be at least ${min}`)
      .max(max, `${label} can be at most ${max}`)
      .refine((n) => !opts.int || Number.isInteger(n), `${label} must be a whole number`)
      .transform((n) => (opts.decimals === undefined ? n : Math.round(n * 10 ** opts.decimals) / 10 ** opts.decimals))
      .optional(),
  ).transform((v) => v ?? null);

/** An account health and ratings check typed in from Seller Central or Seller Hub. Every number is optional, but at least one is needed. */
export const healthCheckSchema = z
  .object({
    brand_id: z.uuid({ error: "Invalid brand" }),
    marketplace: z.enum(MARKETPLACES),
    checked_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date you checked"),
    seller_rating: optional("Seller rating", 0, 5, { decimals: 2 }),
    product_rating: optional("Average product rating", 0, 5, { decimals: 2 }),
    ratings_count: optional("Number of ratings", 0, 100_000_000, { int: true }),
    order_defect_pct: optional("Order defect rate", 0, 100, { decimals: 2 }),
    cancellation_pct: optional("Cancellation rate", 0, 100, { decimals: 2 }),
    late_dispatch_pct: optional("Late dispatch rate", 0, 100, { decimals: 2 }),
    account_health_score: optional("Account Health Rating", 0, 1000, { int: true }),
    note: z.preprocess(emptyToUndefined, z.string().trim().max(300, "Keep the note under 300 characters").optional()).transform((v) => v ?? null),
  })
  .refine((v) => v.checked_on <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), { message: "The date can't be in the future.", path: ["checked_on"] })
  .refine(
    (v) => [v.seller_rating, v.product_rating, v.ratings_count, v.order_defect_pct, v.cancellation_pct, v.late_dispatch_pct, v.account_health_score].some((x) => x !== null),
    { message: "Fill in at least one number.", path: ["seller_rating"] },
  );
export type HealthCheckInput = z.infer<typeof healthCheckSchema>;
