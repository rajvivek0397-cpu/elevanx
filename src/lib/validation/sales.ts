import { z } from "zod";
import { MANUAL_ACTIVITY_KINDS, MAX_IMPORT_ROWS, SALES_STAGES } from "@/lib/domain/sales";
import { emptyToUndefined, websiteUrlSchema } from "./shared";

const optionalText = (label: string, max: number) =>
  z.preprocess(emptyToUndefined, z.string().trim().max(max, `Keep ${label} under ${max} characters`).optional()).transform((v) => v ?? null);

const optionalEmail = z
  .preprocess(emptyToUndefined, z.email({ error: "Enter a valid email address" }).max(254).optional())
  .transform((v) => v ?? null);

const optionalDate = z
  .preprocess(emptyToUndefined, z.iso.date({ error: "Pick a valid date" }).optional())
  .transform((v) => v ?? null);

/** A prospect typed in by hand, or edited. */
export const prospectInputSchema = z.object({
  company_name: z.string().trim().min(2, "Enter the brand or company name").max(120, "Keep the name under 120 characters"),
  website_url: z.preprocess(emptyToUndefined, websiteUrlSchema.optional()).transform((v) => v ?? null),
  category: optionalText("the category", 80),
  city: optionalText("the city", 80),
  contact_name: optionalText("the contact name", 120),
  contact_role: optionalText("the role", 120),
  contact_email: optionalEmail,
  contact_phone: optionalText("the phone number", 30),
  notes: optionalText("the notes", 4000),
});
export type ProspectInput = z.infer<typeof prospectInputSchema>;

export const prospectUpdateSchema = prospectInputSchema.extend({ id: z.uuid({ error: "Invalid prospect" }) });

/** Stage and next follow-up date. */
export const pipelineUpdateSchema = z.object({
  id: z.uuid({ error: "Invalid prospect" }),
  stage: z.enum(SALES_STAGES),
  next_follow_up_on: optionalDate,
});
export type PipelineUpdate = z.infer<typeof pipelineUpdateSchema>;

export const activityInputSchema = z.object({
  prospect_id: z.uuid({ error: "Invalid prospect" }),
  kind: z.enum(MANUAL_ACTIVITY_KINDS),
  summary: z.string().trim().min(1, "Write what happened").max(1000, "Keep it under 1,000 characters"),
});

/** Rows from an imported file, already read in the browser. */
export const importRowsSchema = z.object({
  rows: z
    .array(
      z.object({
        company_name: z.string().trim().min(2).max(120),
        website_url: z.string().max(300).regex(/^https?:\/\//i).nullable(),
        category: z.string().max(80).nullable(),
        city: z.string().max(80).nullable(),
        contact_name: z.string().max(120).nullable(),
        contact_role: z.string().max(120).nullable(),
        contact_email: z.string().max(254).nullable(),
        contact_phone: z.string().max(30).nullable(),
        notes: z.string().max(4000).nullable(),
      }),
    )
    .min(1, "The file has no prospects.")
    .max(MAX_IMPORT_ROWS, `Import at most ${MAX_IMPORT_ROWS} prospects at a time.`),
});

/** What Claude should look for when it searches the web for prospects. */
export const findBrandsSchema = z.object({
  category: z.string().trim().min(2, "Enter a product category").max(120),
  region: optionalText("the region", 120),
  count: z.coerce.number().int().min(3).max(15),
  notes: optionalText("the notes", 500),
});
export type FindBrandsInput = z.infer<typeof findBrandsSchema>;

/** One brand Claude suggested, picked by the team to add. */
export const suggestedProspectSchema = z.object({
  company_name: z.string().trim().min(2).max(120),
  website_url: z.string().max(300).regex(/^https?:\/\//i).nullable(),
  category: z.string().max(80).nullable(),
  city: z.string().max(80).nullable(),
  why: z.string().max(1500),
  source_urls: z.array(z.string().max(1000).regex(/^https?:\/\//i)).max(10),
});
export type SuggestedProspect = z.infer<typeof suggestedProspectSchema>;
export const addSuggestionsSchema = z.object({ prospects: z.array(suggestedProspectSchema).min(1, "Pick at least one brand.").max(15) });

/** Who the emails are signed by, and anything Claude should mention. */
export const draftEmailsSchema = z.object({
  prospect_id: z.uuid({ error: "Invalid prospect" }),
  sender_name: z.string().trim().min(2, "Enter your name").max(80),
  sender_role: optionalText("your role", 80),
  extra: optionalText("the extra notes", 600),
  follow_ups: z.coerce.number().int().min(0).max(3),
});
export type DraftEmailsInput = z.infer<typeof draftEmailsSchema>;

export const emailEditSchema = z.object({
  id: z.uuid({ error: "Invalid email" }),
  subject: z.string().trim().min(1, "The subject can't be empty").max(200),
  body: z.string().trim().min(1, "The email can't be empty").max(6000),
  wait_days: z.coerce.number().int().min(0).max(60),
});

export const markSentSchema = z.object({
  id: z.uuid({ error: "Invalid email" }),
  sent_on: z.iso.date({ error: "Pick a valid date" }),
});
