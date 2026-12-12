import { z } from "zod";
import {
  ACCOUNT_STATUSES,
  BUSINESS_TYPES,
  FULFILMENT_OPTIONS,
  ONBOARDING_MARKETPLACES,
  SECRET_PATTERN,
  SKIPPABLE_ITEMS,
  TEAM_ACCESS,
  TRADEMARK_STATUSES,
} from "@/lib/domain/client-onboarding";
import { emptyToUndefined } from "./shared";

const NO_SECRETS = "Don't type passwords, OTPs or secret keys here. ElevanX only needs IDs and contacts: ask the brand to add the team as a user instead.";

const optionalText = (label: string, max: number) =>
  z
    .preprocess(emptyToUndefined, z.string().trim().max(max, `Keep ${label} under ${max} characters`).optional())
    .transform((v) => v ?? null);

/** Free text that must never hold a login secret. */
const safeText = (label: string, max: number) => optionalText(label, max).refine((v) => !v || !SECRET_PATTERN.test(v), { message: NO_SECRETS });

const optionalEnum = <T extends readonly [string, ...string[]]>(values: T) => z.preprocess(emptyToUndefined, z.enum(values).optional()).transform((v) => v ?? null);

const phone = z
  .preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .regex(/^\+?[0-9][0-9\s-]{6,18}$/, "Enter a valid phone number, e.g. +91 98765 43210")
      .optional(),
  )
  .transform((v) => v ?? null);

const email = z
  .preprocess(emptyToUndefined, z.email({ error: "Enter a valid email" }).max(254).optional())
  .transform((v) => v ?? null);

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export const contactSchema = z.object({
  role: z.string().trim().min(2, "Say what this person does, e.g. Accounts").max(60),
  name: z.string().trim().min(2, "Enter a name").max(120),
  email,
  phone,
});

/** Company and brand details, typed in per brand. */
export const onboardingProfileSchema = z.object({
  brand_id: z.uuid({ error: "Invalid brand" }),
  legal_name: optionalText("the company name", 200),
  business_type: optionalEnum(BUSINESS_TYPES),
  gstin: z
    .preprocess((v) => (typeof v === "string" ? v.replace(/\s+/g, "").toUpperCase() : v), z.string().optional())
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || GSTIN_PATTERN.test(v), { message: "A GSTIN has 15 characters, e.g. 27AAPFU0939F1ZV" }),
  registered_address: safeText("the address", 500),
  trademark_status: optionalEnum(TRADEMARK_STATUSES),
  trademark_number: optionalText("the trademark number", 40),
  brand_story: safeText("the brand story", 2000),
  target_customer: safeText("the target customer", 500),
  usp: safeText("what makes the products different", 500),
  fulfilment: optionalEnum(FULFILMENT_OPTIONS),
  warehouse_city: optionalText("the warehouse city", 120),
  target_marketplaces: z.array(z.enum(ONBOARDING_MARKETPLACES)).min(1, "Pick at least one marketplace").max(15),
  contacts: z.array(contactSchema).max(6, "Add up to 6 extra contacts"),
});
export type OnboardingProfileInput = z.infer<typeof onboardingProfileSchema>;

/** One marketplace account: IDs and contacts only, never a password. */
export const marketplaceAccountSchema = z.object({
  brand_id: z.uuid({ error: "Invalid brand" }),
  marketplace: z.enum(ONBOARDING_MARKETPLACES, { error: "Choose a marketplace" }),
  status: z.enum(ACCOUNT_STATUSES, { error: "Choose the account status" }),
  seller_id: safeText("the seller ID", 120),
  store_name: optionalText("the store name", 120),
  contact_name: optionalText("the contact name", 120),
  contact_email: email,
  contact_phone: phone,
  team_access: z.enum(TEAM_ACCESS),
  notes: safeText("the notes", 500),
});
export type MarketplaceAccountInput = z.infer<typeof marketplaceAccountSchema>;

export const notNeededSchema = z.object({
  brand_id: z.uuid({ error: "Invalid brand" }),
  item: z.enum(SKIPPABLE_ITEMS),
  not_needed: z.boolean(),
});
