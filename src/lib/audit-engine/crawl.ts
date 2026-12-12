import "server-only";
import sharp from "sharp";
import { CRAWLER_TOKEN, decodeText, FetchBlockedError, safeFetch } from "./safe-fetch";
import { extractPage, productsFromShopifyFeed, type PageEvidence, type WebsiteProduct } from "./extract";
import { isAllowedByRobots, parseRobots, parseSitemap, pickPages, rankChildSitemaps, type PolicyKind, type RobotsRules } from "./discover";
import type { CrawlPageType } from "@/lib/validation/website-audit";

// The Website Audit crawler. Bounded on purpose:
// - robots.txt is read first and respected for every page and link check;
// - the home page plus at most 11 more pages (products, categories,
//   policies, contact, about, FAQ), 3 at a time;
// - every request (and every redirect hop) goes through safeFetch, which
//   refuses private and internal addresses, caps size and time;
// - the whole crawl stops starting new requests after CRAWL_BUDGET_MS.
// It uses plain HTTP and an HTML parser, not a headless browser: pages
// that build their content with JavaScript are read as the server sends
// them, and checks mark such pages as "could not check".

export const CRAWL_BUDGET_MS = 75_000;
const CONCURRENCY = 3;
const MAX_LINK_CHECKS = 15;
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 3_500_000;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

export type CrawledPage = {
  url: string;
  type: CrawlPageType;
  policy?: PolicyKind;
  status: number | null;
  robotsAllowed: boolean;
  responseMs: number | null;
  bytes: number | null;
  error: string | null;
  evidence: PageEvidence | null;
};

export type InspectedImage = {
  url: string;
  label: string;
  mediaType: (typeof IMAGE_TYPES)[number];
  base64: string;
  width: number | null;
  height: number | null;
};

export type LinkCheck = { url: string; status: number | null; error: string | null };

export type CrawlResult = {
  homeUrl: string;
  robotsTxt: "found" | "not_found" | "error";
  sitemapUrl: string | null;
  sitemapUrls: string[];
  pages: CrawledPage[];
  skippedByRobots: string[];
  websiteProducts: WebsiteProduct[];
  shopifyCatalog: boolean;
  linkChecks: LinkCheck[];
  images: InspectedImage[];
  notes: string[];
};

type FetchedPage = Omit<CrawledPage, "type" | "policy">;

async function fetchPage(url: string, robots: RobotsRules | null): Promise<FetchedPage> {
  if (!isAllowedByRobots(robots, url))
    return { url, status: null, robotsAllowed: false, responseMs: null, bytes: null, error: "Blocked by robots.txt", evidence: null };
  const started = Date.now();
  try {
    const res = await safeFetch(url);
    const responseMs = Date.now() - started;
    if (!res) return { url, status: null, robotsAllowed: true, responseMs, bytes: null, error: "Page larger than 2 MB", evidence: null };
    const isHtml = res.contentType.includes("html");
    return {
      url: res.url,
      status: res.status,
      robotsAllowed: true,
      responseMs,
      bytes: res.body.byteLength,
      error: isHtml ? null : `Not a web page (${res.contentType || "unknown type"})`,
      evidence: isHtml && res.status < 400 ? extractPage(decodeText(res.body), res.url, res.status) : null,
    };
  } catch (err) {
    if (err instanceof FetchBlockedError) return { url, status: null, robotsAllowed: true, responseMs: null, bytes: null, error: err.message, evidence: null };
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return { url, status: null, robotsAllowed: true, responseMs: null, bytes: null, error: timedOut ? "Timed out" : "Could not be opened", evidence: null };
  }
}

/** Runs tasks a few at a time and stops starting new ones after the deadline. */
async function inBatches<T, R>(items: T[], deadline: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    if (Date.now() > deadline) break;
    out.push(...(await Promise.all(items.slice(i, i + CONCURRENCY).map(fn))));
  }
  return out;
}

async function readRobots(origin: string): Promise<{ state: CrawlResult["robotsTxt"]; rules: RobotsRules | null }> {
  try {
    const res = await safeFetch(`${origin}/robots.txt`, { accept: "text/plain,*/*;q=0.5", maxBytes: 500_000, timeoutMs: 10_000 });
    if (!res) return { state: "error", rules: null };
    if (res.status >= 400) return { state: "not_found", rules: null };
    return { state: "found", rules: parseRobots(decodeText(res.body), CRAWLER_TOKEN) };
  } catch {
    return { state: "error", rules: null };
  }
}

async function fetchXml(url: string): Promise<string | null> {
  try {
    const res = await safeFetch(url, { accept: "application/xml,text/xml,*/*;q=0.5", maxBytes: 3_000_000, timeoutMs: 12_000 });
    if (!res || res.status !== 200) return null;
    return decodeText(res.body);
  } catch {
    return null;
  }
}

/** Finds the sitemap (from robots.txt or /sitemap.xml) and returns its page URLs. */
async function readSitemap(origin: string, robots: RobotsRules | null): Promise<{ url: string | null; locs: string[] }> {
  const candidates = [...(robots?.sitemaps ?? []).filter((s) => s.startsWith(origin)), `${origin}/sitemap.xml`];
  for (const url of [...new Set(candidates)].slice(0, 3)) {
    const xml = await fetchXml(url);
    if (!xml || !/<(urlset|sitemapindex)[\s>]/i.test(xml)) continue;
    const parsed = parseSitemap(xml);
    if (parsed.kind === "urlset") return { url, locs: parsed.locs };
    const children = await Promise.all(rankChildSitemaps(parsed.locs.filter((l) => l.startsWith(origin))).map(fetchXml));
    const locs = children.flatMap((c) => (c ? parseSitemap(c).locs : []));
    return { url, locs: locs.slice(0, 2000) };
  }
  return { url: null, locs: [] };
}

/** Asks image CDNs for a review-sized copy so downloads stay small. */
function sizedImageUrl(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.hostname.endsWith("cdn.shopify.com") || u.pathname.includes("/cdn/shop/")) u.searchParams.set("width", "2048");
    return u.toString();
  } catch {
    return raw;
  }
}

async function fetchImage(url: string, label: string): Promise<InspectedImage | null> {
  try {
    const res = await safeFetch(sizedImageUrl(url), { maxBytes: MAX_IMAGE_BYTES, timeoutMs: 10_000, accept: "image/webp,image/jpeg,image/png,image/*;q=0.8" });
    if (!res || res.status !== 200) return null;
    const type = IMAGE_TYPES.find((t) => res.contentType.toLowerCase().startsWith(t));
    if (!type || res.body.byteLength < 1_000) return null;
    let width: number | null = null;
    let height: number | null = null;
    try {
      const meta = await sharp(res.body).metadata();
      width = meta.width ?? null;
      height = meta.height ?? null;
    } catch {
      // Unreadable image; still keep it for the AI to look at.
    }
    return { url, label, mediaType: type, base64: Buffer.from(res.body).toString("base64"), width, height };
  } catch {
    return null;
  }
}

async function checkLink(url: string): Promise<LinkCheck> {
  try {
    let res = await safeFetch(url, { method: "HEAD", readBody: false, timeoutMs: 8_000 });
    // Some servers refuse HEAD; ask again with GET without reading the page.
    if (res && (res.status === 405 || res.status === 501 || res.status === 403)) res = await safeFetch(url, { readBody: false, timeoutMs: 8_000 });
    return { url, status: res?.status ?? null, error: null };
  } catch (err) {
    return { url, status: null, error: err instanceof FetchBlockedError ? err.message : "Could not be opened" };
  }
}

export type CrawlProgress = (fraction: number) => Promise<void> | void;

export async function crawlSite(websiteUrl: string, onProgress?: CrawlProgress): Promise<CrawlResult> {
  const deadline = Date.now() + CRAWL_BUDGET_MS;
  const notes: string[] = [];
  let origin: string;
  try {
    origin = new URL(websiteUrl).origin;
  } catch {
    throw new FetchBlockedError("The website address is not valid.");
  }

  const robots = await readRobots(origin);
  if (robots.state === "error") notes.push("robots.txt could not be read, so the audit crawled carefully as if every page were allowed.");
  if (!isAllowedByRobots(robots.rules, websiteUrl)) throw new FetchBlockedError("The website's robots.txt asks crawlers not to read its home page, so the audit stopped.");

  const home = await fetchPage(websiteUrl, robots.rules);
  if (!home.evidence) {
    if (home.status && home.status >= 400) throw new FetchBlockedError(`The website answered with an error (HTTP ${home.status}).`);
    if (home.error && home.status === null && !/timed out|could not be opened/i.test(home.error)) throw new FetchBlockedError(home.error);
    throw new FetchBlockedError("The website could not be opened. Check the address and that the site is online.");
  }
  const homeUrl = home.url;
  const homeOrigin = new URL(homeUrl).origin;
  await onProgress?.(0.15);

  // The home page may have redirected to another host (e.g. www.).
  const finalRobots = homeOrigin === origin ? robots : await readRobots(homeOrigin);
  const [sitemap, feed] = await Promise.all([
    readSitemap(homeOrigin, finalRobots.rules),
    (async () => {
      if (!isAllowedByRobots(finalRobots.rules, `${homeOrigin}/products.json`)) return [];
      try {
        const res = await safeFetch(`${homeOrigin}/products.json?limit=250`, { accept: "application/json", maxBytes: 6_000_000 });
        if (res && res.status === 200 && res.contentType.includes("json")) return productsFromShopifyFeed(JSON.parse(decodeText(res.body)), homeOrigin);
      } catch {
        // Not a Shopify store, or the feed is disabled.
      }
      return [];
    })(),
  ]);
  if (!sitemap.url) notes.push("No sitemap was found at /sitemap.xml or in robots.txt.");
  await onProgress?.(0.3);

  const targets = pickPages(homeUrl, {
    policyLinks: home.evidence.policyLinks,
    homeLinks: home.evidence.internalLinks,
    sitemap: sitemap.locs,
    feed: feed.map((p) => p.url).filter((u): u is string => !!u),
  });
  const skippedByRobots = targets.filter((t) => !isAllowedByRobots(finalRobots.rules, t.url)).map((t) => t.url);
  const allowed = targets.filter((t) => isAllowedByRobots(finalRobots.rules, t.url));
  const fetched = await inBatches(allowed, deadline, async (t) => ({ ...(await fetchPage(t.url, finalRobots.rules)), type: t.type, ...(t.policy ? { policy: t.policy } : {}) }));
  if (fetched.length < allowed.length) notes.push(`The crawl time limit was reached; ${allowed.length - fetched.length} planned pages were not read.`);
  if (skippedByRobots.length) notes.push(`${skippedByRobots.length} page(s) were skipped because robots.txt asks crawlers not to read them.`);
  const pages: CrawledPage[] = [{ ...home, type: "home" }, ...fetched];
  await onProgress?.(0.65);

  // Products: the public Shopify feed when there is one, otherwise the
  // structured data (JSON-LD) on the pages that were read.
  let websiteProducts = feed;
  const shopifyCatalog = feed.length > 0;
  if (!shopifyCatalog) {
    const seen = new Set<string>();
    websiteProducts = [];
    for (const p of pages)
      for (const prod of p.evidence?.jsonLdProducts ?? []) {
        const key = `${prod.sku ?? ""}|${prod.name}`;
        if (!seen.has(key)) {
          seen.add(key);
          websiteProducts.push(prod);
        }
      }
  }

  // Broken links: a sample of same-site links that were not crawled.
  const crawled = new Set(pages.flatMap((p) => [p.url, p.url.replace(/\/$/, "")]));
  const linkTargets = [...new Set(pages.flatMap((p) => p.evidence?.internalLinks ?? []))]
    .filter((u) => !crawled.has(u) && !crawled.has(u.replace(/\/$/, "")) && isAllowedByRobots(finalRobots.rules, u))
    .slice(0, MAX_LINK_CHECKS);
  const linkChecks = await inBatches(linkTargets, deadline + 10_000, checkLink);
  await onProgress?.(0.8);

  // Product images: one main image per crawled product, then page images.
  const productPages = pages.filter((p) => p.type === "product" && p.evidence);
  const crawledUrls = new Set(productPages.map((p) => p.url));
  const imageCandidates: { url: string; label: string }[] = [];
  for (const p of websiteProducts) if (p.imageUrls[0] && (!p.url || crawledUrls.has(p.url) || imageCandidates.length < 2)) imageCandidates.push({ url: p.imageUrls[0], label: `Main image of "${p.name}"` });
  for (const page of productPages) for (const img of page.evidence?.images.slice(0, 2) ?? []) imageCandidates.push({ url: img.src, label: `Image on ${page.url}` });
  const uniqueImages = [...new Map(imageCandidates.map((c) => [c.url, c])).values()].slice(0, MAX_IMAGES * 2);
  const images = (await inBatches(uniqueImages, deadline + 15_000, (c) => fetchImage(c.url, c.label))).filter((i): i is InspectedImage => !!i).slice(0, MAX_IMAGES);
  if (!images.length) notes.push("No product images could be downloaded for inspection.");
  await onProgress?.(1);

  return {
    homeUrl,
    robotsTxt: robots.state,
    sitemapUrl: sitemap.url,
    sitemapUrls: sitemap.locs,
    pages,
    skippedByRobots,
    websiteProducts,
    shopifyCatalog,
    linkChecks,
    images,
    notes,
  };
}
