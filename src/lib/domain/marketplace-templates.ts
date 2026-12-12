// Separate listing templates for Amazon.in and Flipkart. Their content
// rules and export columns are kept apart on purpose: a rule for one
// marketplace is never assumed to apply to the other.
//
// Every rule says where it comes from:
//   policy    – the marketplace's published listing policy
//   law       – Indian law that applies to every e-commerce listing
//   guideline – an ElevanX house rule (good practice, not a marketplace rule)
// Marketplace rules change. Check the seller central help pages before
// relying on a limit, and update this file when they change.

export const LISTING_MARKETPLACES = ["amazon", "flipkart"] as const;
export type ListingMarketplace = (typeof LISTING_MARKETPLACES)[number];

export type RuleBasis = "policy" | "law" | "guideline";
export const RULE_BASIS_LABELS: Record<RuleBasis, string> = {
  policy: "Marketplace policy",
  law: "Indian law",
  guideline: "ElevanX guideline",
};

export type TemplateRule = { id: string; text: string; basis: RuleBasis };

export type ListingTemplate = {
  marketplace: ListingMarketplace;
  label: string;
  titleField: "amazon_title" | "flipkart_title";
  titleMax: number;
  titleMaxBasis: RuleBasis;
  /** Characters the title may not contain (unless part of the brand name). */
  titleBannedChars: RegExp;
  /** Amazon: the same word at most twice in a title (articles and prepositions excepted). */
  titleMaxWordRepeats: number | null;
  brandFirst: boolean;
  bulletLabel: string;
  bulletMax: number;
  descriptionMax: number;
  /** Amazon has backend search terms; Flipkart has no equivalent field in our export. */
  backendKeywords: boolean;
  rules: TemplateRule[];
};

/** Declarations Indian law requires on e-commerce listings of packaged goods (Legal Metrology (Packaged Commodities) Rules, 2011). */
export const MANDATORY_DECLARATIONS = [
  { key: "manufacturer", label: "Manufacturer / packer / importer name and address" },
  { key: "country_of_origin", label: "Country of origin" },
  { key: "net_quantity", label: "Net quantity" },
  { key: "mrp", label: "MRP" },
] as const;

const LAW_RULE: TemplateRule = {
  id: "legal_metrology",
  text: "Packaged goods must show manufacturer/packer details, country of origin, net quantity and MRP (Legal Metrology rules). Missing values are asked from the brand, never filled in.",
  basis: "law",
};

export const LISTING_TEMPLATES: Record<ListingMarketplace, ListingTemplate> = {
  amazon: {
    marketplace: "amazon",
    label: "Amazon.in",
    titleField: "amazon_title",
    titleMax: 200,
    titleMaxBasis: "policy",
    titleBannedChars: /[!$?_{}^¬¦]/,
    titleMaxWordRepeats: 2,
    brandFirst: true,
    bulletLabel: "Bullet point",
    bulletMax: 250,
    descriptionMax: 2000,
    backendKeywords: true,
    rules: [
      { id: "title_length", text: "Title up to 200 characters including spaces.", basis: "policy" },
      { id: "title_chars", text: "No ! $ ? _ { } ^ ¬ ¦ in the title unless part of the brand name.", basis: "policy" },
      { id: "title_repeats", text: "The same word no more than twice in the title (except words like 'and', 'for', 'with').", basis: "policy" },
      { id: "title_promo", text: "No promotional words (sale, free, best seller...).", basis: "policy" },
      { id: "backend_keywords", text: "Backend search terms under 250 bytes, no commas, no words already in the title.", basis: "policy" },
      { id: "brand_first", text: "Start the title with the brand name.", basis: "guideline" },
      { id: "bullets", text: "Five bullet points, each under 250 characters.", basis: "guideline" },
      LAW_RULE,
    ],
  },
  flipkart: {
    marketplace: "flipkart",
    label: "Flipkart",
    titleField: "flipkart_title",
    // Flipkart doesn't publish one title limit for all categories; this is our house limit.
    titleMax: 150,
    titleMaxBasis: "guideline",
    titleBannedChars: /[!$?_{}^¬¦*~]/,
    titleMaxWordRepeats: null,
    brandFirst: false,
    bulletLabel: "Key feature",
    bulletMax: 200,
    descriptionMax: 2000,
    backendKeywords: false,
    rules: [
      { id: "title_length", text: "Title kept under 150 characters (Flipkart limits vary by category; check the category template).", basis: "guideline" },
      { id: "title_chars", text: "No decorative symbols in the title.", basis: "guideline" },
      { id: "title_promo", text: "No promotional words (sale, free, best seller...).", basis: "guideline" },
      { id: "bullets", text: "Five key features, each under 200 characters.", basis: "guideline" },
      { id: "attributes", text: "Fill the category's own attribute sheet in Flipkart Seller Hub; attributes are not copied from Amazon.", basis: "guideline" },
      LAW_RULE,
    ],
  },
};

/** Words that may repeat freely in an Amazon title. */
const REPEAT_EXEMPT = new Set(["a", "an", "the", "and", "or", "for", "with", "of", "in", "on", "to", "by", "at", "from", "&", "-", "|", "x"]);

/** Words used more often than the template allows, lower-case. */
export function repeatedTitleWords(title: string, max: number): string[] {
  const counts = new Map<string, number>();
  for (const w of title.toLowerCase().split(/[\s,/|]+/)) {
    const word = w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
    if (!word || REPEAT_EXEMPT.has(word)) continue;
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts].filter(([, n]) => n > max).map(([w]) => w);
}
