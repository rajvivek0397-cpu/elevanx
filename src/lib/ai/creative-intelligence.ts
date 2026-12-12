import "server-only";
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AiStepError, CLAUDE_ANALYSIS_MODEL, getClaude } from "./claude";
import { BACKGROUNDS, QUALITY_ISSUES, SHOT_TYPES } from "@/lib/domain/creative-intelligence";

// The AI half of the Creative Intelligence agent:
// 1. Image review: Claude looks at one product image and says what kind of
//    shot it is and what it sees that the marketplace rules care about (text,
//    watermarks, badges, borders, props, background, quality). The pass /
//    fail decision is made in plain code from these answers
//    (src/lib/domain/creative-intelligence.ts), so the rules stay the same
//    every time.
// 2. Creative brief: from the product details, every image's review, the
//    rule checks and the missing angles, Claude writes what to fix and a
//    shot list for the photographer or designer.
// Bump the versions whenever a prompt or a schema changes.
export const VISION_PROMPT_VERSION = "creative-vision-v1";
export const BRIEF_PROMPT_VERSION = "creative-brief-v1";

export const imageVisionSchema = z.object({
  shot_type: z.enum(SHOT_TYPES).describe("The main kind of shot. front/back/side/angled/top/bottom = the product alone from that view; detail = close-up of material or a feature; scale = shown in a hand or next to an object for size; lifestyle = in use in a real setting; on_model = worn by a person; infographic = image with feature callouts or text; dimensions = size diagram with measurements; in_the_box = everything included laid out; packaging = the retail box; variants = several colours or sizes side by side"),
  description: z.string().describe("One short sentence: what the image shows"),
  product_visible: z.boolean().describe("A product is clearly visible"),
  background: z.enum(BACKGROUNDS).describe("pure_white = plain white studio background; off_white = plain but cream/greyish white; light_grey = plain light grey; coloured = plain coloured or gradient; scene = a room, table, outdoors or any real setting"),
  text_overlay: z.boolean().describe("Text, numbers, icons or callouts ADDED on top of the photo. Text printed on the product or its label does not count."),
  text_seen: z.string().describe("The added text, shortened, or empty"),
  logo_or_watermark: z.boolean().describe("A logo or watermark added on top of the photo (not printed on the product)"),
  badges_or_stickers: z.boolean().describe("Price tags, offer stickers, 'best seller'/'Amazon's choice'-style badges, star ratings, discount bursts"),
  border_or_frame: z.boolean().describe("A border or frame drawn around the image"),
  inset_or_collage: z.boolean().describe("Several photos combined, or small inset pictures"),
  illustration_or_mockup: z.boolean().describe("A drawing, 3D render, clip-art or mock-up rather than a photograph"),
  props: z.boolean().describe("Objects that are clearly not part of the product being sold (food, plants, other products) are in the shot"),
  product_cut_off: z.boolean().describe("Part of the product is cut off by the edge of the image"),
  quality_issues: z.array(z.enum(QUALITY_ISSUES)).describe("Clear quality problems only; empty when the image looks professional"),
  notes: z.string().describe("One sentence for the designer: the most useful improvement, or empty"),
});
export type ImageVisionResult = z.infer<typeof imageVisionSchema>;

const VISION_SYSTEM = `You are the Creative Intelligence agent at ElevanX, an e-commerce accelerator for Indian D2C brands selling on Amazon.in and Flipkart.

You review one product image at a time for a marketplace listing. Answer each question about what is actually visible in the image, literally and carefully. Do not guess about things you cannot see. Text that is printed on the product or its packaging is part of the product: only text, logos and graphics added on top of the photo count as overlays. When in doubt about a quality issue, leave it out.`;

/** Reviews one image. `image` is base64 JPEG. */
export async function reviewImage(image: string, context: { sku: string; product: string; category: string | null; position: number }) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");
  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(imageVisionSchema) },
    system: VISION_SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
          {
            type: "text",
            text: `Product: ${context.product} (SKU ${context.sku}${context.category ? `, category ${context.category}` : ""}).\nThis is image ${context.position} of the listing${context.position === 1 ? " (the MAIN image)" : ""}. Review it.`,
          },
        ],
      },
    ],
  });
  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to review this image.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer.");
  const v = response.parsed_output;
  return {
    model: response.model,
    vision: { ...v, description: v.description.slice(0, 300), text_seen: v.text_seen.slice(0, 200), notes: v.notes.slice(0, 300), quality_issues: [...new Set(v.quality_issues)] },
  };
}

export const creativeBriefSchema = z.object({
  summary: z.string().describe("Two sentences: how ready this SKU's images are for Amazon and Flipkart, and the most important thing to do"),
  main_image: z.object({
    verdict: z.enum(["keep", "fix", "reshoot", "missing"]).describe("keep = passes; fix = editing can solve it; reshoot = needs a new photo; missing = no images yet"),
    advice: z.string().describe("One or two sentences on the main image"),
  }),
  fixes: z
    .array(
      z.object({
        image_position: z.number().int().describe("The image number from the data"),
        problem: z.string().describe("What is wrong, in plain words"),
        fix: z.string().describe("What the designer should do"),
        marketplaces: z.array(z.enum(["amazon", "flipkart"])),
        effort: z.enum(["edit", "reshoot"]),
      }),
    )
    .describe("Fixes for existing images, most important first. Empty if none."),
  shot_list: z
    .array(
      z.object({
        title: z.string().describe("Short name of the shot, e.g. 'Lunch box open on office desk'"),
        shot_type: z.enum(SHOT_TYPES),
        covers: z.string().describe("Which missing angle or weak image this replaces"),
        purpose: z.string().describe("One sentence: what it tells the shopper"),
        setup: z.string().describe("How to shoot or design it: background, angle, lighting, styling, props allowed"),
        on_image_text: z.array(z.string()).describe("Callouts for infographics, taken only from the product details. Empty for photos."),
        marketplaces: z.array(z.enum(["amazon", "flipkart"])).describe("Where this image can be used (images with text: Amazon only)"),
        priority: z.enum(["high", "medium", "low"]),
      }),
    )
    .describe("3 to 8 new images to create, highest priority first"),
  image_order: z.array(z.string()).describe("Recommended order of the final image set, as short shot names, main image first"),
  notes_for_designer: z.array(z.string()).describe("Up to 5 short notes: brand consistency, colours, sizes to export"),
});
export type CreativeBrief = z.infer<typeof creativeBriefSchema>;

const BRIEF_SYSTEM = `You are the Creative Intelligence agent at ElevanX, an e-commerce accelerator for Indian D2C brands selling on Amazon.in and Flipkart.

You receive one product (SKU) with its details, a review of each of its current listing images (what kind of shot it is and the rule checks for Amazon and Flipkart, worked out by code), and the angles that are missing for this kind of product. Write a creative brief the brand's photographer or designer can act on.

Marketplace rules to respect:
- Main image (image 1): the product alone, real photo, pure white background (RGB 255,255,255) on Amazon, white or light grey on Flipkart, filling about 85% of the frame, no added text, logos, badges, borders, insets or props.
- Amazon secondary images may have infographics, text callouts, lifestyle scenes and size diagrams. No marketplace-style badges ("Amazon's Choice", "Best seller") or offers.
- Flipkart images must have no added text, watermarks, price tags or stickers at all, so infographics are Amazon only.
- At least 1000 px on the shortest side; export 2000 x 2000 px JPEG.

Rules for the brief:
- Base fixes on the checks and the review you are given. Never invent problems.
- Use only facts from the product details for on-image text. Never invent numbers, certifications, awards or claims. If a useful fact is missing (e.g. dimensions), say in setup that the brand must supply it.
- Cover every missing required angle in the shot list first, then recommended ones, then weak images worth replacing.
- Keep it practical for an Indian D2C brand with a small budget: one studio day, simple props, Indian homes and settings for lifestyle shots.
- Short, plain sentences in Indian English.`;

export async function writeCreativeBrief(payload: unknown) {
  const claude = getClaude();
  if (!claude) throw new AiStepError("Claude is not configured");
  const response = await claude.beta.messages.parse({
    model: CLAUDE_ANALYSIS_MODEL,
    max_tokens: 12000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(creativeBriefSchema) },
    system: BRIEF_SYSTEM,
    messages: [{ role: "user", content: `SKU and its images (JSON):\n${JSON.stringify(payload)}` }],
  });
  if (response.stop_reason === "refusal") throw new AiStepError("Claude declined to write this brief.");
  if (response.stop_reason === "max_tokens") throw new AiStepError("Claude's answer was cut off. Try again.");
  if (!response.parsed_output) throw new AiStepError("Claude returned an unreadable answer.");
  return { model: response.model, brief: response.parsed_output };
}
