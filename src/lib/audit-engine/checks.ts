// The rule engine: fixed, measurable checks over what the crawler actually
// read. Pure code, no AI and no network. Each check passes, warns, fails, or
// is "unavailable" when the crawl could not give it the data it needs; an
// unavailable check is never counted as a failure.

import type { CrawlResult, CrawledPage } from "./crawl";
import type { PricingAnalysis } from "@/lib/domain/audit-pricing";
import type { Severity } from "@/lib/validation/audit-report";
import type { CheckResult, CheckStatus, WebsiteCategoryKey } from "@/lib/validation/website-audit";

export type CheckInput = {
  crawl: Pick<CrawlResult, "homeUrl" | "robotsTxt" | "sitemapUrl" | "sitemapUrls" | "pages" | "websiteProducts" | "shopifyCatalog" | "linkChecks" | "images">;
  auditType: "basic" | "advanced";
  pricing: PricingAnalysis;
  catalogueCount: number;
};

/** Pages with fewer words than this were probably built by JavaScript, so content checks skip them. */
export const THIN_PAGE_WORDS = 60;

type Def = { id: string; category: WebsiteCategoryKey; title: string; severity: Severity; impact: string; recommendation: string };
type Outcome = { status: CheckStatus; evidence: string; pages?: string[]; severity?: Severity };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const pathOf = (url: string) => {
  try {
    const u = new URL(url);
    return u.pathname || "/";
  } catch {
    return url;
  }
};
const listPaths = (urls: string[], max = 4) => urls.slice(0, max).map(pathOf).join(", ") + (urls.length > max ? ` and ${urls.length - max} more` : "");

const readable = (pages: CrawledPage[]) => pages.filter((p) => p.evidence);
const withContent = (pages: CrawledPage[]) => readable(pages).filter((p) => (p.evidence?.wordCount ?? 0) >= THIN_PAGE_WORDS);
const unavailable = (why: string): Outcome => ({ status: "unavailable", evidence: why });

type Check = Def & { run: (input: CheckInput) => Outcome };

export const CHECKS: Check[] = [
  // ------------------------------------------------------------- SEO
  {
    id: "seo_title",
    category: "seo",
    title: "Every page has a clear title",
    severity: "high",
    impact: "The page title is the headline shoppers see in Google results; a missing or poor title loses clicks.",
    recommendation: "Give every page a unique title of 15-70 characters that names the product or page and the brand.",
    run: ({ crawl }) => {
      const pages = readable(crawl.pages);
      if (!pages.length) return unavailable("No pages could be read.");
      const missing = pages.filter((p) => !p.evidence?.title).map((p) => p.url);
      if (missing.length) return { status: "fail", evidence: `No <title> tag on ${plural(missing.length, "page")}: ${listPaths(missing)}.`, pages: missing };
      const bad = pages.filter((p) => {
        const len = p.evidence?.title?.length ?? 0;
        return len < 15 || len > 70;
      });
      if (bad.length)
        return {
          status: "warning",
          severity: "low",
          evidence: `Title length outside 15-70 characters on ${plural(bad.length, "page")}: ${bad
            .slice(0, 3)
            .map((p) => `${pathOf(p.url)} (${p.evidence?.title?.length} chars)`)
            .join(", ")}.`,
          pages: bad.map((p) => p.url),
        };
      return { status: "pass", evidence: `All ${plural(pages.length, "page")} read have a title of 15-70 characters.` };
    },
  },
  {
    id: "seo_meta_description",
    category: "seo",
    title: "Pages have a meta description",
    severity: "medium",
    impact: "Without a description, Google picks random page text for the search snippet, which usually sells the product badly.",
    recommendation: "Write a unique 120-160 character description for the home page, each category and each product.",
    run: ({ crawl }) => {
      const pages = readable(crawl.pages);
      if (!pages.length) return unavailable("No pages could be read.");
      const missing = pages.filter((p) => !p.evidence?.metaDescription).map((p) => p.url);
      if (!missing.length) return { status: "pass", evidence: `All ${plural(pages.length, "page")} read have a meta description.` };
      return { status: missing.length === pages.length ? "fail" : missing.length > 1 ? "fail" : "warning", evidence: `No meta description on ${plural(missing.length, "page")} of ${pages.length}: ${listPaths(missing)}.`, pages: missing };
    },
  },
  {
    id: "seo_h1",
    category: "seo",
    title: "Pages have a main heading (H1)",
    severity: "medium",
    impact: "The main heading tells shoppers and search engines what the page is about.",
    recommendation: "Add one H1 heading per page: the product name on product pages, the category name on category pages.",
    run: ({ crawl }) => {
      const pages = withContent(crawl.pages);
      if (!pages.length) return unavailable("No page had enough readable content without JavaScript.");
      const missing = pages.filter((p) => !p.evidence?.h1.length).map((p) => p.url);
      if (!missing.length) return { status: "pass", evidence: `All ${plural(pages.length, "page")} with content have an H1 heading.` };
      return { status: "fail", evidence: `No H1 heading on ${plural(missing.length, "page")}: ${listPaths(missing)}.`, pages: missing };
    },
  },
  {
    id: "seo_image_alt",
    category: "seo",
    title: "Images have alt text",
    severity: "low",
    impact: "Alt text helps image search, screen readers, and shoppers on slow connections.",
    recommendation: "Describe each product image in its alt text, e.g. \"Steel lunch box 750 ml, front view\".",
    run: ({ crawl }) => {
      const pages = readable(crawl.pages);
      const total = pages.reduce((s, p) => s + (p.evidence?.images.length ?? 0), 0);
      if (!total) return unavailable("No images were found in the pages' HTML.");
      const missing = pages.reduce((s, p) => s + (p.evidence?.imagesWithoutAlt ?? 0), 0);
      const share = missing / Math.max(total, missing);
      const worst = pages.filter((p) => (p.evidence?.imagesWithoutAlt ?? 0) > 0).map((p) => p.url);
      const evidence = `${missing} of ${total} images on the pages read have no alt text${worst.length ? ` (e.g. ${listPaths(worst, 3)})` : ""}.`;
      if (share <= 0.1) return { status: "pass", evidence };
      return { status: share > 0.5 ? "fail" : "warning", evidence, pages: worst };
    },
  },
  {
    id: "seo_sitemap",
    category: "seo",
    title: "The site has an XML sitemap",
    severity: "medium",
    impact: "A sitemap helps Google find every product and category page, especially new ones.",
    recommendation: "Publish /sitemap.xml (most store platforms can do this automatically) and list it in robots.txt.",
    run: ({ crawl }) => {
      if (!crawl.sitemapUrl) return { status: "fail", evidence: "No sitemap at /sitemap.xml and none listed in robots.txt." };
      if (!crawl.sitemapUrls.length) return { status: "warning", evidence: `Sitemap found at ${crawl.sitemapUrl} but it lists no page addresses.` };
      return { status: "pass", evidence: `Sitemap found at ${crawl.sitemapUrl} with ${crawl.sitemapUrls.length}${crawl.sitemapUrls.length >= 2000 ? "+" : ""} addresses.` };
    },
  },
  {
    id: "seo_noindex",
    category: "seo",
    title: "Important pages can appear in Google",
    severity: "critical",
    impact: "A \"noindex\" tag hides the page from Google completely.",
    recommendation: "Remove the noindex robots tag from the home, category and product pages.",
    run: ({ crawl }) => {
      const pages = readable(crawl.pages).filter((p) => ["home", "product", "category"].includes(p.type));
      if (!pages.length) return unavailable("No home, product or category page could be read.");
      const hidden = pages.filter((p) => p.evidence?.noindex).map((p) => p.url);
      if (hidden.length) return { status: "fail", evidence: `A noindex robots tag is on ${plural(hidden.length, "page")}: ${listPaths(hidden)}.`, pages: hidden };
      return { status: "pass", evidence: `None of the ${plural(pages.length, "home, product or category page")} read has a noindex tag.` };
    },
  },

  // ------------------------------------------------------- Product listing
  {
    id: "product_price",
    category: "product_listing",
    title: "Product pages show a price",
    severity: "high",
    impact: "Shoppers leave when they can't see the price.",
    recommendation: "Show the selling price (and MRP when discounted) near the product name on every product page.",
    run: ({ crawl }) => {
      const pages = readable(crawl.pages).filter((p) => p.type === "product");
      if (!pages.length) return unavailable("No product pages were found or could be read.");
      const known = (p: CrawledPage) =>
        (p.evidence?.priceMentions.length ?? 0) > 0 ||
        (p.evidence?.jsonLdProducts.some((j) => j.price !== null) ?? false) ||
        crawl.websiteProducts.some((w) => w.url === p.url && w.price !== null);
      const checkable = pages.filter((p) => known(p) || (p.evidence?.wordCount ?? 0) >= THIN_PAGE_WORDS);
      if (!checkable.length) return unavailable("The product pages build their content with JavaScript, so prices could not be read.");
      const missing = checkable.filter((p) => !known(p)).map((p) => p.url);
      if (!missing.length) return { status: "pass", evidence: `A price was found on all ${plural(checkable.length, "product page")} read.` };
      return { status: "fail", evidence: `No price found on ${plural(missing.length, "product page")}: ${listPaths(missing)}.`, pages: missing };
    },
  },
  {
    id: "product_image_count",
    category: "product_listing",
    title: "Products have at least 4 photos",
    severity: "medium",
    impact: "Shoppers can't touch the product; fewer than 4 photos (angles, size, details, use) lowers conversion.",
    recommendation: "Show at least 4-7 photos per product: front, back or side, close-up, scale or in use, and packaging.",
    run: ({ crawl }) => {
      const products = crawl.websiteProducts.filter((p) => p.imageCount > 0 || p.source === "shopify");
      if (!products.length) return unavailable("No product data with image lists (product feed or structured data) was found.");
      const unique = [...new Map(products.map((p) => [p.url ?? p.name, p])).values()];
      const few = unique.filter((p) => p.imageCount < 4);
      const evidence = `${few.length} of ${plural(unique.length, "product")} have fewer than 4 photos${few.length ? ` (e.g. ${few
        .slice(0, 3)
        .map((p) => `"${p.name}": ${p.imageCount}`)
        .join(", ")})` : ""}.`;
      if (!few.length) return { status: "pass", evidence };
      return { status: few.length / unique.length > 0.3 ? "fail" : "warning", evidence, pages: few.map((p) => p.url).filter((u): u is string => !!u).slice(0, 5) };
    },
  },
  {
    id: "product_description",
    category: "product_listing",
    title: "Products have a real description",
    severity: "medium",
    impact: "Thin descriptions leave shoppers' questions (size, material, use, care) unanswered and rank poorly.",
    recommendation: "Write at least 200 characters per product: benefits, material, size, what's in the box, care and usage.",
    run: ({ crawl }) => {
      const products = [...new Map(crawl.websiteProducts.filter((p) => p.descriptionLength !== null).map((p) => [p.url ?? p.name, p])).values()];
      if (!products.length) return unavailable("No product descriptions were available in a product feed or structured data.");
      const short = products.filter((p) => (p.descriptionLength ?? 0) < 200);
      const evidence = `${short.length} of ${plural(products.length, "product")} have a description under 200 characters${short.length ? ` (e.g. ${short
        .slice(0, 3)
        .map((p) => `"${p.name}": ${p.descriptionLength}`)
        .join(", ")})` : ""}.`;
      if (!short.length) return { status: "pass", evidence };
      return { status: short.length / products.length > 0.3 ? "fail" : "warning", evidence, pages: short.map((p) => p.url).filter((u): u is string => !!u).slice(0, 5) };
    },
  },
  {
    id: "product_schema",
    category: "product_listing",
    title: "Product pages have product structured data",
    severity: "medium",
    impact: "Structured product data lets Google show price, stock and ratings in results, which earns more clicks.",
    recommendation: "Add schema.org Product markup (JSON-LD) with name, image, price, currency and availability to every product page.",
    run: ({ crawl }) => {
      const pages = readable(crawl.pages).filter((p) => p.type === "product");
      if (!pages.length) return unavailable("No product pages were found or could be read.");
      const missing = pages.filter((p) => !p.evidence?.jsonLdProducts.length).map((p) => p.url);
      if (!missing.length) return { status: "pass", evidence: `Product structured data found on all ${plural(pages.length, "product page")} read.` };
      return { status: "fail", evidence: `No Product structured data on ${plural(missing.length, "product page")} of ${pages.length}: ${listPaths(missing)}.`, pages: missing };
    },
  },
  {
    id: "product_image_resolution",
    category: "product_listing",
    title: "Product photos are large enough to zoom",
    severity: "medium",
    impact: "Small photos look blurry on phones and can't be zoomed; Amazon and Flipkart want at least 1000 px.",
    recommendation: "Upload product photos at least 1500 px on the shorter side (2000 px is better).",
    run: ({ crawl }) => {
      const measured = crawl.images.filter((i) => i.width && i.height);
      if (!measured.length) return unavailable("No product photos could be downloaded and measured.");
      const short = (i: (typeof measured)[number]) => Math.min(i.width as number, i.height as number);
      const small = measured.filter((i) => short(i) < 1000);
      const evidence = `${small.length} of ${plural(measured.length, "photo")} measured are under 1000 px on the shorter side${small.length ? ` (${small
        .slice(0, 3)
        .map((i) => `${i.width}×${i.height}`)
        .join(", ")})` : ""}.`;
      if (!small.length) return { status: "pass", evidence };
      return { status: small.some((i) => short(i) < 500) ? "fail" : "warning", evidence };
    },
  },
  {
    id: "product_price_above_mrp",
    category: "product_listing",
    title: "No price is above MRP",
    severity: "critical",
    impact: "Selling above the printed MRP is not allowed in India and gets listings blocked on marketplaces.",
    recommendation: "Correct the selling price or the MRP shown so the price is never above MRP.",
    run: ({ pricing }) => {
      if (!pricing.websiteProductsWithPrice) return unavailable("No product prices were found in a product feed or structured data.");
      const above = pricing.websiteAboveMrp;
      if (!above.length) return { status: "pass", evidence: `None of the ${plural(pricing.websiteProductsWithPrice, "priced product")} is above its MRP.` };
      return {
        status: "fail",
        evidence: `${plural(above.length, "product")} priced above MRP: ${above
          .slice(0, 3)
          .map((p) => `"${p.name}" ₹${p.price} vs MRP ₹${p.mrp}`)
          .join("; ")}.`,
        pages: above.map((p) => p.url).filter((u): u is string => !!u).slice(0, 5),
      };
    },
  },
  {
    id: "product_catalogue_match",
    category: "product_listing",
    title: "Website prices match the catalogue",
    severity: "high",
    impact: "Different prices on the website and in the catalogue confuse customers and break marketplace price parity.",
    recommendation: "Update the website or the catalogue so MRP and selling price match for each SKU.",
    run: ({ auditType, pricing, catalogueCount }) => {
      if (auditType !== "advanced") return unavailable("Only checked in an advanced audit (website plus catalogue).");
      if (!catalogueCount) return unavailable("The brand has no catalogue products in ElevanX.");
      if (!pricing.matches.length) return unavailable(`None of the ${catalogueCount} catalogue SKUs could be matched to a website product.`);
      const bad = pricing.matches.filter((m) => m.issues.length);
      const evidence = `${bad.length} of ${plural(pricing.matches.length, "matched SKU")} have a price or MRP difference${bad.length ? ` (e.g. ${bad
        .slice(0, 3)
        .map((m) => `${m.sku}: ${m.issues[0]}`)
        .join("; ")})` : ""}.`;
      if (!bad.length) return { status: "pass", evidence };
      return { status: bad.length / pricing.matches.length > 0.2 ? "fail" : "warning", evidence, pages: bad.map((m) => m.websiteUrl).filter((u): u is string => !!u).slice(0, 5) };
    },
  },

  // ----------------------------------------------------- User experience
  {
    id: "ux_mobile_viewport",
    category: "user_experience",
    title: "The site is set up for phones",
    severity: "high",
    impact: "Most Indian shoppers buy on a phone; without a mobile viewport the page shows as a tiny desktop page.",
    recommendation: "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> to every page (theme setting on most platforms).",
    run: ({ crawl }) => {
      const pages = readable(crawl.pages);
      if (!pages.length) return unavailable("No pages could be read.");
      const missing = pages.filter((p) => !/width\s*=\s*device-width/i.test(p.evidence?.viewport ?? "")).map((p) => p.url);
      if (!missing.length) return { status: "pass", evidence: `All ${plural(pages.length, "page")} read set a mobile viewport (width=device-width).` };
      return { status: "fail", evidence: `No mobile viewport setting on ${plural(missing.length, "page")}: ${listPaths(missing)}.`, pages: missing };
    },
  },
  {
    id: "ux_mobile_rendering",
    category: "user_experience",
    title: "Mobile layout (rendered in a phone browser)",
    severity: "medium",
    impact: "Text size, tap targets and layout on a real phone screen.",
    recommendation: "Open the home and a product page on a phone and check text size, buttons and menus.",
    run: () => unavailable("Needs a real browser to draw the page at phone size, which the audit server does not run. Check by hand on a phone."),
  },
  {
    id: "ux_broken_links",
    category: "user_experience",
    title: "No broken internal links",
    severity: "medium",
    impact: "Links that lead to an error page lose shoppers and look neglected.",
    recommendation: "Fix or remove the broken links, or redirect the old addresses to the right pages.",
    run: ({ crawl }) => {
      const crawlBroken = crawl.pages.filter((p) => p.type !== "home" && p.status !== null && p.status >= 400 && p.status !== 403 && p.status !== 429);
      const checked = crawl.linkChecks.filter((l) => l.status !== null);
      if (!checked.length && !crawlBroken.length) return unavailable("No internal links could be checked.");
      const broken = [...checked.filter((l) => (l.status as number) >= 400 && l.status !== 403 && l.status !== 429).map((l) => ({ url: l.url, status: l.status })), ...crawlBroken.map((p) => ({ url: p.url, status: p.status }))];
      const total = checked.length + crawl.pages.length - 1;
      const evidence = broken.length
        ? `${plural(broken.length, "broken link")} out of ${total} checked: ${broken
            .slice(0, 4)
            .map((b) => `${pathOf(b.url)} (HTTP ${b.status})`)
            .join(", ")}.`
        : `All ${plural(total, "internal link")} checked answered without an error.`;
      if (!broken.length) return { status: "pass", evidence };
      return { status: "fail", severity: broken.length > 3 ? "high" : "medium", evidence, pages: broken.map((b) => b.url) };
    },
  },
  {
    id: "ux_search",
    category: "user_experience",
    title: "Shoppers can search the site",
    severity: "low",
    impact: "Shoppers who search usually know what they want; without search they leave.",
    recommendation: "Add a visible search box in the header.",
    run: ({ crawl }) => {
      const home = crawl.pages.find((p) => p.type === "home")?.evidence;
      if (!home) return unavailable("The home page could not be read.");
      if (home.hasSearch) return { status: "pass", evidence: "A search box was found on the home page." };
      if (home.wordCount < THIN_PAGE_WORDS) return unavailable("The home page builds its content with JavaScript, so the search box could not be looked for.");
      return { status: "warning", evidence: "No search box (search input or search form) was found in the home page HTML." };
    },
  },

  // ----------------------------------------------------- Conversion
  {
    id: "conv_add_to_cart",
    category: "conversion",
    title: "Product pages have an Add to cart or Buy button",
    severity: "high",
    impact: "Without a clear buy button, interested shoppers can't purchase.",
    recommendation: "Show a large \"Add to cart\" or \"Buy now\" button near the price on every product page.",
    run: ({ crawl }) => {
      const pages = readable(crawl.pages).filter((p) => p.type === "product");
      if (!pages.length) return unavailable("No product pages were found or could be read.");
      const checkable = pages.filter((p) => p.evidence?.hasAddToCart || (p.evidence?.wordCount ?? 0) >= THIN_PAGE_WORDS);
      if (!checkable.length) return unavailable("The product pages build their buttons with JavaScript, so they could not be checked.");
      const missing = checkable.filter((p) => !p.evidence?.hasAddToCart).map((p) => p.url);
      if (!missing.length) return { status: "pass", evidence: `An Add to cart or Buy now button was found on all ${plural(checkable.length, "product page")} read.` };
      return { status: "fail", evidence: `No Add to cart or Buy now button found in the HTML of ${plural(missing.length, "product page")}: ${listPaths(missing)}.`, pages: missing };
    },
  },
  {
    id: "conv_stock",
    category: "conversion",
    title: "Most products are in stock",
    severity: "high",
    impact: "Out of stock products turn paid and organic visits into lost sales.",
    recommendation: "Restock best sellers first, and hide or show \"notify me\" on long-term out of stock items.",
    run: ({ crawl }) => {
      const known = crawl.websiteProducts.filter((p) => p.available !== null);
      if (!known.length) return unavailable("No stock information was found in a product feed or structured data.");
      const out = known.filter((p) => p.available === false);
      const share = out.length / known.length;
      const evidence = `${out.length} of ${plural(known.length, "product or variant", "products or variants")} are out of stock (${Math.round(share * 100)}%)${out.length ? `, e.g. ${out
        .slice(0, 3)
        .map((p) => `"${p.name}"`)
        .join(", ")}` : ""}.`;
      if (share <= 0.1) return { status: "pass", evidence };
      return { status: share > 0.3 ? "fail" : "warning", evidence, pages: out.map((p) => p.url).filter((u): u is string => !!u).slice(0, 5) };
    },
  },
  {
    id: "conv_contact_options",
    category: "conversion",
    title: "Shoppers can reach the brand",
    severity: "medium",
    impact: "A phone number, WhatsApp or email answers pre-purchase questions and builds trust, especially for COD buyers.",
    recommendation: "Show a phone number or WhatsApp link and an email in the header or footer, and on a contact page.",
    run: ({ crawl }) => {
      const pages = readable(crawl.pages).filter((p) => ["home", "contact", "about"].includes(p.type));
      if (!pages.length) return unavailable("Neither the home page nor a contact page could be read.");
      const has = { phone: false, whatsapp: false, email: false };
      for (const p of pages) for (const k of Object.keys(has) as (keyof typeof has)[]) has[k] ||= !!p.evidence?.contactSignals[k];
      const found = (Object.keys(has) as (keyof typeof has)[]).filter((k) => has[k]);
      const contactPage = pages.some((p) => p.type === "contact");
      const evidence = `${found.length ? `Found: ${found.join(", ")}` : "No phone number, WhatsApp link or email found"} on ${listPaths(pages.map((p) => p.url))}. ${contactPage ? "A contact page was read." : "No contact page was found."}`;
      if (found.length >= 2 && contactPage) return { status: "pass", evidence };
      return { status: found.length ? "warning" : "fail", evidence };
    },
  },

  // ----------------------------------------------------- Trust
  ...(
    [
      ["returns", "trust_return_policy", "A return and refund policy is published", "high", "Shoppers check returns before paying, and marketplaces and payment gateways expect a clear policy."],
      ["shipping", "trust_shipping_policy", "A shipping policy is published", "medium", "Delivery time and charges are a top question before buying, especially outside metros."],
    ] as const
  ).map(
    ([kind, id, title, severity, impact]): Check => ({
      id,
      category: "trust",
      title,
      severity,
      impact,
      recommendation: `Publish a ${kind === "returns" ? "return, refund and exchange" : "shipping and delivery"} policy page and link it in the footer.`,
      run: ({ crawl }) => {
        const page = crawl.pages.find((p) => p.type === "policy" && p.policy === kind);
        if (!page) return { status: "fail", evidence: `No ${kind === "returns" ? "return or refund" : "shipping or delivery"} policy link was found on the home page, in the sitemap or in the page addresses read.` };
        if (!page.robotsAllowed) return unavailable(`The ${kind} policy page (${pathOf(page.url)}) is blocked by robots.txt.`);
        if (page.status === null) return unavailable(`The ${kind} policy page (${pathOf(page.url)}) could not be opened: ${page.error ?? "unknown error"}.`);
        if (page.status >= 400) return { status: "fail", evidence: `The ${kind} policy link (${pathOf(page.url)}) answers with HTTP ${page.status}.`, pages: [page.url] };
        if ((page.evidence?.wordCount ?? 0) < 80) return { status: "warning", evidence: `The ${kind} policy page (${pathOf(page.url)}) has only ${page.evidence?.wordCount ?? 0} words of readable text.`, pages: [page.url] };
        return { status: "pass", evidence: `${kind === "returns" ? "Return" : "Shipping"} policy found at ${pathOf(page.url)} (${page.evidence?.wordCount} words).`, pages: [page.url] };
      },
    }),
  ),
  {
    id: "trust_privacy_terms",
    category: "trust",
    title: "Privacy policy and terms are published",
    severity: "medium",
    impact: "Required by payment gateways and Indian data protection rules; shoppers look for them before sharing details.",
    recommendation: "Publish a privacy policy and terms of service and link both in the footer.",
    run: ({ crawl }) => {
      const found = (kind: "privacy" | "terms") => crawl.pages.find((p) => p.type === "policy" && p.policy === kind && p.status !== null && p.status < 400);
      const privacy = found("privacy");
      const terms = found("terms");
      const evidence = `Privacy policy: ${privacy ? pathOf(privacy.url) : "not found"}. Terms: ${terms ? pathOf(terms.url) : "not found"}.`;
      if (privacy && terms) return { status: "pass", evidence };
      return { status: privacy || terms ? "warning" : "fail", evidence };
    },
  },

  // ----------------------------------------------------- Technical
  {
    id: "tech_https",
    category: "technical",
    title: "The site uses HTTPS",
    severity: "critical",
    impact: "Browsers mark plain HTTP sites as \"Not secure\", and shoppers won't pay on them.",
    recommendation: "Turn on HTTPS (free with most hosts) and redirect every http:// address to https://.",
    run: ({ crawl }) =>
      crawl.homeUrl.startsWith("https:")
        ? { status: "pass", evidence: `The home page is served over HTTPS (${crawl.homeUrl}).` }
        : { status: "fail", evidence: `The home page is served without HTTPS (${crawl.homeUrl}).`, pages: [crawl.homeUrl] },
  },
  {
    id: "tech_response_time",
    category: "technical",
    title: "The home page loads quickly",
    severity: "medium",
    impact: "Slow pages lose mobile shoppers before they see a product.",
    recommendation: "Compress images, remove unused apps and scripts, and use your platform's CDN.",
    run: ({ crawl }) => {
      const home = crawl.pages.find((p) => p.type === "home");
      if (!home?.responseMs) return unavailable("The home page response time was not measured.");
      const s = (home.responseMs / 1000).toFixed(1);
      const kb = home.bytes ? `, ${Math.round(home.bytes / 1024)} KB of HTML` : "";
      const evidence = `The home page HTML took ${s} s to download from the ElevanX server${kb}. This measures the server, not a full browser load.`;
      if (home.responseMs < 1500) return { status: "pass", evidence };
      return { status: home.responseMs < 3500 ? "warning" : "fail", evidence };
    },
  },
  {
    id: "tech_page_errors",
    category: "technical",
    title: "Pages load without server errors",
    severity: "high",
    impact: "Pages that fail to load lose every visitor who lands on them.",
    recommendation: "Ask the developer or platform to fix the pages that return errors.",
    run: ({ crawl }) => {
      const tried = crawl.pages.filter((p) => p.robotsAllowed);
      const errors = tried.filter((p) => (p.status !== null && p.status >= 500) || (p.status === null && p.error && !/robots|not a web page/i.test(p.error)));
      if (!errors.length) return { status: "pass", evidence: `All ${plural(tried.length, "page")} the crawler opened answered without a server error or time-out.` };
      return {
        status: "fail",
        evidence: `${plural(errors.length, "page")} failed: ${errors
          .slice(0, 4)
          .map((p) => `${pathOf(p.url)} (${p.status ? `HTTP ${p.status}` : p.error})`)
          .join(", ")}.`,
        pages: errors.map((p) => p.url),
      };
    },
  },
  {
    id: "tech_mixed_content",
    category: "technical",
    title: "No insecure (http://) content on secure pages",
    severity: "medium",
    impact: "Insecure images or scripts on an HTTPS page trigger browser warnings or don't load.",
    recommendation: "Change http:// image, script and stylesheet links to https://.",
    run: ({ crawl }) => {
      const pages = readable(crawl.pages).filter((p) => p.url.startsWith("https:"));
      if (!pages.length) return unavailable("No HTTPS pages were read.");
      const bad = pages.filter((p) => (p.evidence?.mixedContent ?? 0) > 0);
      if (!bad.length) return { status: "pass", evidence: `No http:// images, scripts or stylesheets on the ${plural(pages.length, "HTTPS page")} read.` };
      return { status: "fail", evidence: `Insecure http:// resources on ${plural(bad.length, "page")}: ${bad.map((p) => `${pathOf(p.url)} (${p.evidence?.mixedContent})`).slice(0, 4).join(", ")}.`, pages: bad.map((p) => p.url) };
    },
  },
];

/** Headline used when a check fails or warns. */
export const PROBLEM_TITLES: Record<string, string> = {
  seo_title: "Page titles are missing or the wrong length",
  seo_meta_description: "Pages are missing a meta description",
  seo_h1: "Pages are missing a main heading (H1)",
  seo_image_alt: "Many images have no alt text",
  seo_sitemap: "No usable XML sitemap",
  seo_noindex: "Important pages are hidden from Google (noindex)",
  product_price: "Product pages don't show a price",
  product_image_count: "Products have fewer than 4 photos",
  product_description: "Product descriptions are too short",
  product_schema: "Product pages lack product structured data",
  product_image_resolution: "Product photos are too small to zoom",
  product_price_above_mrp: "Products are priced above MRP",
  product_catalogue_match: "Website prices don't match the catalogue",
  ux_mobile_viewport: "Pages are not set up for phones",
  ux_broken_links: "Broken internal links",
  ux_search: "No site search",
  conv_add_to_cart: "Product pages have no Add to cart button",
  conv_stock: "Many products are out of stock",
  conv_contact_options: "Few ways to contact the brand",
  trust_return_policy: "Return and refund policy missing or weak",
  trust_shipping_policy: "Shipping policy missing or weak",
  trust_privacy_terms: "Privacy policy or terms missing",
  tech_https: "The site doesn't use HTTPS",
  tech_response_time: "The home page is slow to load",
  tech_page_errors: "Pages fail with server errors",
  tech_mixed_content: "Insecure http:// content on secure pages",
};

/** Runs every check. A check that throws is reported as unavailable, never as a failure. */
export function runChecks(input: CheckInput): CheckResult[] {
  return CHECKS.map((c) => {
    let outcome: Outcome;
    try {
      outcome = c.run(input);
    } catch (err) {
      console.error(`[audit check ${c.id}]`, err);
      outcome = unavailable("This check hit an internal error and was skipped.");
    }
    return {
      id: c.id,
      category: c.category,
      title: c.title,
      problem: PROBLEM_TITLES[c.id] ?? c.title,
      status: outcome.status,
      severity: outcome.severity ?? c.severity,
      evidence: outcome.evidence,
      pages: (outcome.pages ?? []).slice(0, 8),
      recommendation: c.recommendation,
      impact: c.impact,
    };
  });
}
