// Pure parsing of fetched storefront pages into compact evidence for the
// audit. No network access here, so every function is unit-testable.

import { parse, type HTMLElement } from "node-html-parser";

export type PageImage = { src: string; alt: string | null; width: number | null; height: number | null };

export type WebsiteProduct = {
  source: "shopify" | "json-ld";
  name: string;
  url: string | null;
  sku: string | null;
  price: number | null;
  /** Compare-at / list price shown as MRP, when the site shows one. */
  mrp: number | null;
  currency: string | null;
  available: boolean | null;
  imageCount: number;
  imageUrls: string[];
  descriptionLength: number | null;
  productType: string | null;
};

export type PageEvidence = {
  url: string;
  status: number;
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  ogImage: string | null;
  h1: string[];
  headings: string[];
  textExcerpt: string;
  wordCount: number;
  images: PageImage[];
  imagesWithoutAlt: number;
  productLinks: string[];
  policyLinks: Record<string, string | null>;
  /** Marketplace hosts the site links to (Amazon, Flipkart, ...). */
  marketplaceLinks: string[];
  socialLinks: string[];
  hasAddToCart: boolean;
  hasSearch: boolean;
  outOfStockMentions: number;
  contactSignals: { whatsapp: boolean; phone: boolean; email: boolean };
  priceMentions: string[];
  jsonLdProducts: WebsiteProduct[];
  /** Content of <meta name="viewport">, or null. */
  viewport: string | null;
  /** True when <meta name="robots"> says noindex. */
  noindex: boolean;
  /** Same-site links (no query string or fragment), for link checks and page discovery. */
  internalLinks: string[];
  /** http:// images, scripts, stylesheets and frames on an https page. */
  mixedContent: number;
};

const TEXT_EXCERPT_CHARS = 3500;
const MAX_IMAGES = 40;
const MAX_PRODUCT_LINKS = 30;
const MAX_INTERNAL_LINKS = 150;
const POLICY_PATTERNS: Record<string, RegExp> = {
  returns: /return|refund|exchange/i,
  shipping: /shipping|delivery/i,
  contact: /contact/i,
  privacy: /privacy/i,
  terms: /terms|conditions/i,
  about: /about/i,
};

const MARKETPLACE_HOSTS = /(^|\.)(amazon\.in|amzn\.(in|to)|flipkart\.com|myntra\.com|nykaa\.com|meesho\.com|ajio\.com|tatacliq\.com|jiomart\.com|firstcry\.com|snapdeal\.com)$/i;
const SOCIAL_HOSTS = /(^|\.)(instagram\.com|facebook\.com|youtube\.com|x\.com|twitter\.com|linkedin\.com|pinterest\.com)$/i;

const clean = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const orNull = (s: string | null | undefined) => {
  const c = clean(s);
  return c ? c : null;
};

export function absoluteUrl(href: string | null | undefined, base: string): string | null {
  if (!href) return null;
  const h = href.trim();
  if (!h || h.startsWith("data:") || h.startsWith("javascript:") || h.startsWith("mailto:") || h.startsWith("tel:") || h.startsWith("#")) return null;
  try {
    const u = new URL(h.startsWith("//") ? `https:${h}` : h, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u.toString();
  } catch {
    return null;
  }
}

export function toNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const n = Number(v.replace(/[₹,\s]|rs\.?|inr/gi, ""));
  return Number.isFinite(n) && v.trim() !== "" ? n : null;
}

function intAttr(el: HTMLElement, name: string): number | null {
  const n = parseInt(el.getAttribute(name) ?? "", 10);
  return Number.isFinite(n) ? n : null;
}

/** Paths that look like a product page on common Indian D2C platforms. */
export function isProductPath(pathname: string): boolean {
  return /\/(products?|p|item|shop)\/[^/]+/i.test(pathname) && !/\/(collections|category|categories)\/?$/i.test(pathname);
}

function asArray<T>(v: T | T[] | undefined | null): T[] {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

type JsonObject = Record<string, unknown>;
const isObject = (v: unknown): v is JsonObject => typeof v === "object" && v !== null && !Array.isArray(v);

function typeIncludes(node: JsonObject, type: string) {
  return asArray(node["@type"] as string | string[]).some((t) => typeof t === "string" && t.toLowerCase() === type);
}

/** Every Product node in JSON-LD, including inside @graph and ItemList. */
function collectProductNodes(node: unknown, out: JsonObject[], depth = 0) {
  if (depth > 6) return;
  if (Array.isArray(node)) {
    for (const n of node) collectProductNodes(n, out, depth + 1);
    return;
  }
  if (!isObject(node)) return;
  if (typeIncludes(node, "product") || typeIncludes(node, "productgroup")) out.push(node);
  for (const key of ["@graph", "itemListElement", "item", "hasVariant"]) if (key in node) collectProductNodes(node[key], out, depth + 1);
}

export function productsFromJsonLd(blocks: string[], pageUrl: string): WebsiteProduct[] {
  const nodes: JsonObject[] = [];
  for (const raw of blocks) {
    try {
      collectProductNodes(JSON.parse(raw), nodes);
    } catch {
      // Malformed JSON-LD is common; skip it.
    }
  }
  return nodes.slice(0, 50).map((n) => {
    const offers = asArray(n.offers as unknown).filter(isObject);
    const offer = offers[0] ?? {};
    const priceSpec = asArray(offer.priceSpecification as unknown).filter(isObject);
    const listPrice = priceSpec.find((p) => String(p.priceType ?? "").toLowerCase().includes("listprice"));
    const images = asArray(n.image as unknown)
      .map((i) => (typeof i === "string" ? i : isObject(i) ? String(i.url ?? "") : ""))
      .map((i) => absoluteUrl(i, pageUrl))
      .filter((i): i is string => !!i);
    const availability = typeof offer.availability === "string" ? offer.availability.toLowerCase() : null;
    return {
      source: "json-ld" as const,
      name: clean(String(n.name ?? "")) || "Unnamed product",
      url: absoluteUrl(typeof n.url === "string" ? n.url : null, pageUrl) ?? pageUrl,
      sku: orNull(typeof n.sku === "string" ? n.sku : null),
      price: toNumber(offer.price ?? offer.lowPrice),
      mrp: listPrice ? toNumber(listPrice.price) : null,
      currency: orNull(typeof offer.priceCurrency === "string" ? offer.priceCurrency : null),
      available: availability ? availability.includes("instock") || availability.includes("in_stock") : null,
      imageCount: images.length,
      imageUrls: images.slice(0, 5),
      descriptionLength: typeof n.description === "string" ? clean(n.description).length : null,
      productType: orNull(typeof n.category === "string" ? n.category : null),
    };
  });
}

export function extractPage(html: string, url: string, status: number): PageEvidence {
  const root = parse(html, { comment: false, blockTextElements: { script: true, style: false, noscript: false, pre: true } });
  const meta = (selector: string) => orNull(root.querySelector(selector)?.getAttribute("content"));

  const isHttps = url.startsWith("https:");
  const mixedContent = isHttps
    ? root.querySelectorAll("img[src], script[src], iframe[src], link[rel=stylesheet]").filter((el) => /^http:\/\//i.test(el.getAttribute("src") ?? el.getAttribute("href") ?? "")).length
    : 0;
  const viewport = orNull(root.querySelector('meta[name="viewport"]')?.getAttribute("content"));
  const noindex = /noindex/i.test(root.querySelector('meta[name="robots"]')?.getAttribute("content") ?? "");

  const jsonLdBlocks = root
    .querySelectorAll('script[type="application/ld+json"]')
    .map((s) => s.rawText)
    .filter(Boolean);
  for (const s of root.querySelectorAll("script, style, noscript, svg, template")) s.remove();

  const images: PageImage[] = [];
  let imagesWithoutAlt = 0;
  for (const img of root.querySelectorAll("img")) {
    const src = absoluteUrl(img.getAttribute("src") ?? img.getAttribute("data-src") ?? img.getAttribute("srcset")?.split(/[\s,]+/)[0], url);
    if (!src) continue;
    const alt = orNull(img.getAttribute("alt"));
    if (!alt) imagesWithoutAlt++;
    if (images.length < MAX_IMAGES) images.push({ src, alt, width: intAttr(img, "width"), height: intAttr(img, "height") });
  }

  const origin = new URL(url).origin;
  const productLinks = new Set<string>();
  const policyLinks: Record<string, string | null> = Object.fromEntries(Object.keys(POLICY_PATTERNS).map((k) => [k, null]));
  const marketplaceLinks = new Set<string>();
  const socialLinks = new Set<string>();
  const internalLinks = new Set<string>();
  for (const a of root.querySelectorAll("a")) {
    const href = absoluteUrl(a.getAttribute("href"), url);
    if (!href) continue;
    const u = new URL(href);
    if (u.origin !== origin) {
      const host = u.hostname.replace(/^www\./, "");
      if (MARKETPLACE_HOSTS.test(host)) marketplaceLinks.add(host);
      else if (SOCIAL_HOSTS.test(host)) socialLinks.add(host);
      continue;
    }
    if (internalLinks.size < MAX_INTERNAL_LINKS) internalLinks.add(`${u.origin}${u.pathname}`);
    if (isProductPath(u.pathname) && productLinks.size < MAX_PRODUCT_LINKS) productLinks.add(`${u.origin}${u.pathname}`);
    const label = `${clean(a.text)} ${u.pathname}`;
    for (const [key, re] of Object.entries(POLICY_PATTERNS)) if (!policyLinks[key] && re.test(label)) policyLinks[key] = href;
  }

  const body = root.querySelector("body") ?? root;
  const text = clean(body.text);
  const lower = text.toLowerCase();
  const buttons = root
    .querySelectorAll("button, input[type=submit], a")
    .map((b) => clean(b.text || b.getAttribute("value")).toLowerCase())
    .join(" | ");

  return {
    url,
    status,
    title: orNull(root.querySelector("title")?.text),
    metaDescription: meta('meta[name="description"]'),
    canonical: orNull(root.querySelector('link[rel="canonical"]')?.getAttribute("href")),
    ogImage: absoluteUrl(meta('meta[property="og:image"]'), url),
    h1: root.querySelectorAll("h1").map((h) => clean(h.text)).filter(Boolean).slice(0, 5),
    headings: root.querySelectorAll("h2, h3").map((h) => clean(h.text)).filter(Boolean).slice(0, 25),
    textExcerpt: text.slice(0, TEXT_EXCERPT_CHARS),
    wordCount: text ? text.split(" ").length : 0,
    images,
    imagesWithoutAlt,
    productLinks: [...productLinks],
    policyLinks,
    marketplaceLinks: [...marketplaceLinks],
    socialLinks: [...socialLinks],
    hasAddToCart: /add to (cart|bag)|buy now/.test(buttons),
    hasSearch: !!root.querySelector('input[type="search"], form[action*="search"], input[name="q"]'),
    outOfStockMentions: (lower.match(/out of stock|sold out|currently unavailable/g) ?? []).length,
    contactSignals: {
      whatsapp: /wa\.me|whatsapp/i.test(html),
      phone: /(\+91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/.test(text),
      email: /[\w.+-]+@[\w-]+\.[\w.]+/.test(text),
    },
    priceMentions: [...new Set(text.match(/(₹|rs\.?|inr)\s?[\d,]+(\.\d{1,2})?/gi) ?? [])].slice(0, 30),
    jsonLdProducts: productsFromJsonLd(jsonLdBlocks, url),
    viewport,
    noindex,
    internalLinks: [...internalLinks],
    mixedContent,
  };
}

/** Parses Shopify's public /products.json feed, which many Indian D2C stores expose. */
export function productsFromShopifyFeed(json: unknown, origin: string): WebsiteProduct[] {
  if (!isObject(json) || !Array.isArray(json.products)) return [];
  const out: WebsiteProduct[] = [];
  for (const p of json.products.filter(isObject)) {
    const images = asArray(p.images as unknown)
      .filter(isObject)
      .map((i) => (typeof i.src === "string" ? i.src : null))
      .filter((s): s is string => !!s);
    const variants = asArray(p.variants as unknown).filter(isObject);
    const body = typeof p.body_html === "string" ? clean(parse(p.body_html).text) : "";
    const handle = typeof p.handle === "string" ? p.handle : null;
    // One entry per variant so variant SKUs can be matched to the catalogue.
    for (const v of variants.length ? variants : [{}]) {
      const variantTitle = typeof v.title === "string" && v.title !== "Default Title" ? ` (${v.title})` : "";
      out.push({
        source: "shopify",
        name: `${clean(String(p.title ?? "Unnamed product"))}${variantTitle}`,
        url: handle ? `${origin}/products/${handle}` : null,
        sku: orNull(typeof v.sku === "string" ? v.sku : null),
        price: toNumber(v.price),
        mrp: toNumber(v.compare_at_price),
        currency: "INR",
        available: typeof v.available === "boolean" ? v.available : null,
        imageCount: images.length,
        imageUrls: images.slice(0, 5),
        descriptionLength: body.length,
        productType: orNull(typeof p.product_type === "string" ? p.product_type : null),
      });
    }
  }
  return out;
}
