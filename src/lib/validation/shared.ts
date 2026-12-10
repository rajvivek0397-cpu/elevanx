import { z } from "zod";

/** Turns "" from a form field into undefined, so optional fields stay optional. */
export const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

export const uuidSchema = z.uuid({ error: "Invalid id" });

/** http(s) URL. Adds https:// when the user typed a bare domain. */
export const websiteUrlSchema = z.preprocess(
  (v) => {
    if (typeof v !== "string") return v;
    const t = v.trim();
    if (t === "") return undefined;
    return /^https?:\/\//i.test(t) ? t : `https://${t}`;
  },
  z
    .url({ protocol: /^https?$/, hostname: z.regexes.domain, error: "Enter a valid website, e.g. https://brand.in" })
    .max(300),
);

/** Rupee amount: positive, max two decimals, below ₹1 crore per unit. */
export const priceSchema = (label: string) =>
  z.coerce
    .number({ error: `${label} must be a number` })
    .positive(`${label} must be more than 0`)
    .max(9_999_999, `${label} is too large`)
    .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, {
      error: `${label} can have at most 2 decimals`,
    })
    .transform((n) => Math.round(n * 100) / 100);

export type ActionResult<T = undefined> =
  | { ok: true; data?: T; message?: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

export function fieldErrorsOf(error: z.ZodError) {
  return z.flattenError(error).fieldErrors as Record<string, string[] | undefined>;
}
