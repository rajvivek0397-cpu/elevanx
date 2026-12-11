import "server-only";
import { decodeText, FetchBlockedError, safeFetch } from "./safe-fetch";
import { extractPage, productsFromShopifyFeed, type PageEvidence, type WebsiteProduct } from "./extract";

// Gathers what the audit looks at: the home page, a few product pages, the
// public product feed when the store has one, and a handful of product images.

export type AuditImage = { url: string; label: string; mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; base64: string };

export type SiteEvidence = {
  pages: PageEvidence[];
  websiteProducts: WebsiteProduct[];
  shopifyCatalog: boolean;
  images: AuditImage[];
  notes: string[];
};

const MAX_PRODUCT_PAGES = 3;
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 3_500_000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

async function fetchPage(url: string): Promise<PageEvidence | null> {
  const res = await safeFetch(url);
  if (!res || !res.contentType.includes("html")) return null;
  return extractPage(decodeText(res.body), res.url, res.status);
}

/** Asks image CDNs for a review-sized copy so uploads stay small. */
function sizedImageUrl(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.hostname.endsWith("cdn.shopify.com") || u.pathname.includes("/cdn/shop/")) u.searchParams.set("width", "1200");
    return u.toString();
  } catch {
    return raw;
  }
}

async function fetchImage(url: string, label: string): Promise<AuditImage | null> {
  try {
    const res = await safeFetch(sizedImageUrl(url), { maxBytes: MAX_IMAGE_BYTES, timeoutMs: 10_000, accept: "image/webp,image/jpeg,image/png,image/*;q=0.8" });
    if (!res || res.status !== 200) return null;
    const type = IMAGE_TYPES.find((t) => res.contentType.toLowerCase().startsWith(t));
    if (!type || res.body.byteLength < 1_000) return null;
    return { url, label, mediaType: type, base64: Buffer.from(res.body).toString("base64") };
  } catch {
    return null;
  }
}

export async function collectSiteEvidence(websiteUrl: string): Promise<SiteEvidence> {
  const notes: string[] = [];
  let home: PageEvidence | null;
  try {
    home = await fetchPage(websiteUrl);
  } catch (err) {
    if (err instanceof FetchBlockedError) throw err;
    throw new FetchBlockedError("The website could not be opened. Check the address and that the site is online.");
  }
  if (!home) throw new FetchBlockedError("The website did not return a readable page.");
  if (home.status >= 400) throw new FetchBlockedError(`The website answered with an error (HTTP ${home.status}).`);
  const origin = new URL(home.url).origin;

  // Shopify stores expose their catalogue publicly at /products.json.
  let websiteProducts: WebsiteProduct[] = [];
  let shopifyCatalog = false;
  try {
    const feed = await safeFetch(`${origin}/products.json?limit=250`, { accept: "application/json", maxBytes: 6_000_000 });
    if (feed && feed.status === 200 && feed.contentType.includes("json")) {
      websiteProducts = productsFromShopifyFeed(JSON.parse(decodeText(feed.body)), origin);
      shopifyCatalog = websiteProducts.length > 0;
    }
  } catch {
    // Not a Shopify store, or the feed is disabled.
  }
  if (!shopifyCatalog) notes.push("No public product feed was found, so products were read from page markup only.");

  const candidates = [
    ...new Set([
      ...home.productLinks,
      ...websiteProducts.map((p) => p.url).filter((u): u is string => !!u),
    ]),
  ].slice(0, MAX_PRODUCT_PAGES);
  const productPages = (await Promise.all(candidates.map((u) => fetchPage(u).catch(() => null)))).filter((p): p is PageEvidence => !!p);
  if (!candidates.length) notes.push("No product pages were linked from the home page.");

  const pages = [home, ...productPages];
  if (!shopifyCatalog) {
    const seen = new Set<string>();
    for (const p of pages)
      for (const prod of p.jsonLdProducts) {
        const key = `${prod.sku ?? ""}|${prod.name}`;
        if (!seen.has(key)) {
          seen.add(key);
          websiteProducts.push(prod);
        }
      }
  }

  // Product photos first (one per product), then page images as a fallback.
  const imageCandidates: { url: string; label: string }[] = [];
  for (const p of websiteProducts) if (p.imageUrls[0]) imageCandidates.push({ url: p.imageUrls[0], label: `Main image of "${p.name}"` });
  for (const page of productPages) for (const img of page.images.slice(0, 2)) imageCandidates.push({ url: img.src, label: `Image on ${page.url}` });
  if (home.ogImage) imageCandidates.push({ url: home.ogImage, label: "Home page share image" });
  const uniqueImages = [...new Map(imageCandidates.map((c) => [c.url, c])).values()].slice(0, MAX_IMAGES * 2);
  const images = (await Promise.all(uniqueImages.map((c) => fetchImage(c.url, c.label)))).filter((i): i is AuditImage => !!i).slice(0, MAX_IMAGES);
  if (!images.length) notes.push("No product images could be downloaded for review.");

  return { pages, websiteProducts, shopifyCatalog, images, notes };
}
