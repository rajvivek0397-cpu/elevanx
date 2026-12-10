import { z } from "zod";
import { BRAND_CATEGORIES, COUNTRY_CODES } from "@/lib/domain/constants";
import { emptyToUndefined, websiteUrlSchema } from "./shared";

export const onboardingStatusSchema = z.enum(["not_started", "in_progress", "completed", "on_hold"]);

export const brandInputSchema = z.object({
  name: z.string().trim().min(2, "Brand name must be at least 2 characters").max(120),
  website_url: websiteUrlSchema.optional(),
  category: z.enum(BRAND_CATEGORIES, { error: "Choose a category" }),
  country: z.enum(COUNTRY_CODES, { error: "Choose a country" }),
  contact_name: z.preprocess(emptyToUndefined, z.string().trim().max(120).optional()),
  contact_email: z.preprocess(emptyToUndefined, z.email({ error: "Enter a valid email" }).max(254).optional()),
  contact_phone: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .regex(/^\+?[0-9][0-9\s-]{6,18}$/, "Enter a valid phone number, e.g. +91 98765 43210")
      .optional(),
  ),
  onboarding_status: onboardingStatusSchema.default("not_started"),
  notes: z.preprocess(emptyToUndefined, z.string().trim().max(2000).optional()),
});

export type BrandInput = z.infer<typeof brandInputSchema>;

export const brandStatusUpdateSchema = z.object({
  brandId: z.uuid(),
  status: onboardingStatusSchema,
});
