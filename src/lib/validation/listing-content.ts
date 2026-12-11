import { z } from "zod";
import { BULLET_COUNT, MAX_APLUS_MODULES } from "@/lib/domain/listing-content";
import { LISTING_AI_BATCH_SIZE } from "@/lib/domain/constants";

const text = (label: string, max: number) => z.string().trim().max(max, `${label} is too long (max ${max} characters)`);

export const listingContentSchema = z.object({
  amazon_title: text("Amazon title", 500),
  flipkart_title: text("Flipkart title", 500),
  bullets: z.array(text("A bullet point", 1000)).length(BULLET_COUNT),
  description: text("Description", 5000),
  backend_keywords: text("Backend keywords", 1000),
  aplus_brief: z.object({
    headline: text("A+ headline", 300),
    modules: z
      .array(z.object({ heading: text("A+ heading", 200), copy: text("A+ copy", 1000), image_idea: text("A+ image idea", 500) }))
      .max(MAX_APLUS_MODULES),
  }),
  facts_needed: z.array(text("A missing detail", 200)).max(10),
});

export const saveListingSchema = z.object({
  id: z.uuid({ error: "Invalid listing" }),
  content: listingContentSchema,
  approve: z.boolean(),
});
export type SaveListingInput = z.infer<typeof saveListingSchema>;

export const generateListingsSchema = z.object({
  run_id: z.uuid({ error: "Invalid analysis" }),
  item_ids: z.array(z.uuid()).min(1, "Choose at least one SKU").max(LISTING_AI_BATCH_SIZE),
  rewrite: z.boolean(),
});
export type GenerateListingsInput = z.infer<typeof generateListingsSchema>;
