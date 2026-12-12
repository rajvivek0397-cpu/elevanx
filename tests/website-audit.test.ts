import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async (host: string) => (host === "internal.acme.in" ? [{ address: "10.0.0.5", family: 4 }] : [{ address: "104.16.1.1", family: 4 }])),
}));

import { classifyUrl, isAllowedByRobots, parseRobots, parseSitemap, pickPages, rankChildSitemaps } from "@/lib/audit-engine/discover";
import { crawlSite, type CrawlResult, type CrawledPage } from "@/lib/audit-engine/crawl";
import { runChecks, CHECKS, type CheckInput } from "@/lib/audit-engine/checks";
import { buildFindings } from "@/lib/audit-engine/findings";
import { buildInterpretPayload } from "@/lib/audit-engine/interpret";
import { extractPage } from "@/lib/audit-engine/extract";
import { FetchBlockedError } from "@/lib/audit-engine/safe-fetch";
import { analysePricing } from "@/lib/domain/audit-pricing";
import { overallWebsiteScore, scoreCategories } from "@/lib/domain/website-audit-scoring";
import { websiteAuditReportSchema, WEBSITE_CATEGORY_WEIGHTS, type CheckResult, type WebsiteAiOutput } from "@/lib/validation/website-audit";

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");

// ---------------------------------------------------------------------------
// robots.txt and sitemaps
// ---------------------------------------------------------------------------
describe("robots.txt", () => {
  const txt = `
User-agent: *
Disallow: /checkout
Disallow: /account/
Allow: /account/help
Disallow: /*?sort=
Sitemap: https://acme.in/sitemap.xml

User-agent: BadBot
Disallow: /
`;
  const rules = parseRobots(txt, "ElevanXAuditBot");

  it("uses the * group when there is no group for our crawler", () => {
    expect(isAllowedByRobots(rules, "https://acme.in/")).toBe(true);
    expect(isAllowedByRobots(rules, "https://acme.in/checkout")).toBe(false);
    expect(isAllowedByRobots(rules, "https://acme.in/account/orders")).toBe(false);
    expect(isAllowedByRobots(rules, "https://acme.in/account/help")).toBe(true);
    expect(isAllowedByRobots(rules, "https://acme.in/collections/all?sort=price")).toBe(false);
    expect(rules.sitemaps).toEqual(["https://acme.in/sitemap.xml"]);
  });

  it("prefers a group naming our crawler", () => {
    const own = parseRobots("User-agent: *\nDisallow:\n\nUser-agent: ElevanXAuditBot\nDisallow: /", "ElevanXAuditBot");
    expect(isAllowedByRobots(own, "https://acme.in/")).toBe(false);
  });

  it("allows everything when there are no rules", () => {
    expect(isAllowedByRobots(null, "https://acme.in/x")).toBe(true);
    expect(isAllowedByRobots(parseRobots("User-agent: *\nDisallow:", "x"), "https://acme.in/x")).toBe(true);
  });
});

describe("sitemaps and page choice", () => {
  it("reads urlsets and indexes", () => {
    expect(parseSitemap("<urlset><url><loc>https://acme.in/products/a</loc></url><url><loc> https://acme.in/b?x=1&amp;y=2 </loc></url></urlset>")).toEqual({
      kind: "urlset",
      locs: ["https://acme.in/products/a", "https://acme.in/b?x=1&y=2"],
    });
    const idx = parseSitemap("<sitemapindex><sitemap><loc>https://acme.in/sitemap_blogs.xml</loc></sitemap><sitemap><loc>https://acme.in/sitemap_products_1.xml</loc></sitemap></sitemapindex>");
    expect(idx.kind).toBe("index");
    expect(rankChildSitemaps(idx.locs)[0]).toContain("products");
  });

  it("classifies pages", () => {
    const home = "https://acme.in/";
    expect(classifyUrl("https://acme.in/products/neem", home)).toBe("product");
    expect(classifyUrl("https://acme.in/collections/face", home)).toBe("category");
    expect(classifyUrl("https://acme.in/policies/refund-policy", home)).toBe("policy");
    expect(classifyUrl("https://acme.in/pages/contact", home)).toBe("contact");
    expect(classifyUrl("https://acme.in/blogs/news", home)).toBe("other");
    expect(classifyUrl("https://acme.in/pages/refund-and-return", home)).toBe("policy");
    expect(classifyUrl("https://acme.in/pages/terms-of-service", home)).toBe("policy");
    expect(classifyUrl("https://acme.in/en/blog/porting-node-with-microsofts-help", home)).toBe("other");
    expect(classifyUrl("https://acme.in/blogs/journal/our-return-policy-explained", home)).toBe("other");
    expect(classifyUrl("https://acme.in/pages/faqs", home)).toBe("faq");
  });

  it("picks a bounded mix of pages, labelled policy links first", () => {
    const homeLinks = Array.from({ length: 20 }, (_, i) => `https://acme.in/products/p${i}`);
    const picked = pickPages("https://acme.in/", {
      policyLinks: { returns: "https://acme.in/pages/policy-2", shipping: null, contact: "https://acme.in/pages/contact", privacy: null, terms: null, about: null },
      homeLinks: [...homeLinks, "https://other.com/products/x", "https://acme.in/collections/a", "https://acme.in/collections/b", "https://acme.in/collections/c"],
      sitemap: ["https://acme.in/policies/shipping-policy", "https://acme.in/policies/privacy-policy", "https://acme.in/pages/faq"],
      feed: [],
    });
    expect(picked.length).toBeLessThanOrEqual(11);
    expect(picked[0]).toEqual({ url: "https://acme.in/pages/policy-2", type: "policy", policy: "returns" });
    expect(picked.filter((p) => p.type === "product")).toHaveLength(4);
    expect(picked.filter((p) => p.type === "category")).toHaveLength(2);
    expect(picked.some((p) => p.policy === "shipping")).toBe(true);
    expect(picked.every((p) => p.url.startsWith("https://acme.in/"))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Crawler (network mocked)
// ---------------------------------------------------------------------------
const html = (body: string, head = "") => new Response(`<html><head>${head}</head><body>${body}</body></html>`, { headers: { "content-type": "text/html" } });
const HOME_HEAD = `<title>Acme Naturals – Herbal skincare</title><meta name="description" content="Herbal skincare"><meta name="viewport" content="width=device-width, initial-scale=1">`;
const HOME_BODY = `<h1>Acme Naturals</h1><input type="search" name="q"><p>${words(80)} Call +91 98765 43210 or hello@acme.in</p>
<a href="/products/neem">Neem</a><a href="/collections/face">Face</a><a href="/pages/refunds">Refund policy</a><a href="/pages/contact">Contact us</a><a href="/old-page">Old</a><a href="/checkout">Checkout</a>`;

function mockFetch(routes: Record<string, () => Response>) {
  const calls: { url: string; method: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      const url = input.toString();
      calls.push({ url, method: init?.method ?? "GET" });
      const key = Object.keys(routes)
        .sort((a, b) => b.length - a.length)
        .find((k) => url === k || url.startsWith(`${k}?`));
      return key ? routes[key]() : new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("crawlSite", () => {
  it("respects robots.txt, reads the sitemap, picks pages and checks links", async () => {
    const calls = mockFetch({
      "https://acme.in/robots.txt": () => new Response("User-agent: *\nDisallow: /checkout\nSitemap: https://acme.in/sitemap.xml", { headers: { "content-type": "text/plain" } }),
      "https://acme.in/sitemap.xml": () => new Response("<urlset><url><loc>https://acme.in/policies/shipping-policy</loc></url></urlset>", { headers: { "content-type": "application/xml" } }),
      "https://acme.in/": () => html(HOME_BODY, HOME_HEAD),
      "https://acme.in/products/neem": () =>
        html(
          `<h1>Neem Face Wash</h1><p>₹249 ${words(80)}</p><button>Add to cart</button><script type="application/ld+json">{"@type":"Product","name":"Neem","offers":{"price":"249","availability":"https://schema.org/InStock"},"image":["https://acme.in/neem.jpg"]}</script>`,
          `<title>Neem Face Wash | Acme Naturals</title><meta name="viewport" content="width=device-width">`,
        ),
      "https://acme.in/collections/face": () => html(`<h1>Face</h1><p>${words(80)}</p>`, "<title>Face care | Acme Naturals</title>"),
      "https://acme.in/pages/refunds": () => html(`<h1>Refunds</h1><p>${words(120)}</p>`, "<title>Refund policy | Acme</title>"),
      "https://acme.in/pages/contact": () => html(`<h1>Contact</h1><p>${words(70)} WhatsApp us</p>`, "<title>Contact | Acme Naturals</title>"),
      "https://acme.in/policies/shipping-policy": () => html(`<h1>Shipping</h1><p>${words(100)}</p>`, "<title>Shipping policy | Acme</title>"),
      "https://acme.in/old-page": () => new Response(null, { status: 404 }),
    });
    const progress: number[] = [];
    const crawl = await crawlSite("https://acme.in/", (f) => {
      progress.push(f);
    });

    expect(crawl.robotsTxt).toBe("found");
    expect(crawl.sitemapUrl).toBe("https://acme.in/sitemap.xml");
    expect(crawl.pages.map((p) => p.type).sort()).toEqual(["category", "contact", "home", "policy", "policy", "product"]);
    expect(crawl.pages.find((p) => p.policy === "returns")?.url).toBe("https://acme.in/pages/refunds");
    // robots.txt: /checkout was never requested, not even as a link check.
    expect(calls.some((c) => c.url.includes("/checkout"))).toBe(false);
    expect(crawl.linkChecks).toContainEqual({ url: "https://acme.in/old-page", status: 404, error: null });
    expect(calls.find((c) => c.url === "https://acme.in/old-page")?.method).toBe("HEAD");
    expect(crawl.websiteProducts.map((p) => p.name)).toEqual(["Neem"]);
    expect(progress.at(-1)).toBe(1);
  });

  it("stops when robots.txt blocks the home page", async () => {
    mockFetch({ "https://acme.in/robots.txt": () => new Response("User-agent: *\nDisallow: /", { headers: { "content-type": "text/plain" } }) });
    await expect(crawlSite("https://acme.in/")).rejects.toThrow(/robots\.txt/);
  });

  it("refuses a redirect to a private address", async () => {
    mockFetch({ "https://acme.in/": () => new Response(null, { status: 302, headers: { location: "http://internal.acme.in/admin" } }) });
    await expect(crawlSite("https://acme.in/")).rejects.toBeInstanceOf(FetchBlockedError);
  });
});

// ---------------------------------------------------------------------------
// Rule checks, scoring and findings
// ---------------------------------------------------------------------------
function page(type: CrawledPage["type"], url: string, body: string, head = "", extra: Partial<CrawledPage> = {}): CrawledPage {
  return { url, type, status: 200, robotsAllowed: true, responseMs: 800, bytes: 50_000, error: null, evidence: extractPage(`<html><head>${head}</head><body>${body}</body></html>`, url, 200), ...extra };
}

function input(pages: CrawledPage[], extra: Partial<CheckInput["crawl"]> = {}): CheckInput {
  const crawl: CheckInput["crawl"] = {
    homeUrl: "https://acme.in/",
    robotsTxt: "found",
    sitemapUrl: "https://acme.in/sitemap.xml",
    sitemapUrls: ["https://acme.in/a"],
    pages,
    websiteProducts: [],
    shopifyCatalog: false,
    linkChecks: [],
    images: [],
    ...extra,
  };
  return { crawl, auditType: "basic", pricing: analysePricing(crawl.websiteProducts, []), catalogueCount: 0 };
}

const byId = (results: CheckResult[], id: string) => results.find((r) => r.id === id) as CheckResult;

describe("rule checks", () => {
  it("has between 10 and 30 checks across all six categories", () => {
    expect(CHECKS.length).toBeGreaterThanOrEqual(10);
    expect(new Set(CHECKS.map((c) => c.category)).size).toBe(6);
    expect(new Set(CHECKS.map((c) => c.id)).size).toBe(CHECKS.length);
  });

  it("fails what is measurably missing, with evidence", () => {
    const results = runChecks(
      input([
        page("home", "https://acme.in/", `<h1>Acme</h1><p>${words(80)}</p>`, "<title>Acme Naturals herbal skincare</title>"),
        page("product", "https://acme.in/products/neem", `<p>${words(80)}</p>`, "<title>Neem Face Wash | Acme Naturals</title>"),
      ]),
    );
    const meta = byId(results, "seo_meta_description");
    expect(meta.status).toBe("fail");
    expect(meta.evidence).toContain("/products/neem");
    expect(byId(results, "seo_h1").pages).toEqual(["https://acme.in/products/neem"]);
    expect(byId(results, "ux_mobile_viewport").status).toBe("fail");
    expect(byId(results, "conv_add_to_cart").status).toBe("fail");
    expect(byId(results, "trust_return_policy").status).toBe("fail");
    expect(byId(results, "tech_https").status).toBe("pass");
  });

  it("marks checks unavailable instead of failing when the data is not there", () => {
    const results = runChecks(input([page("home", "https://acme.in/", "<div id=app></div>", "<title>Acme</title>")]));
    for (const id of ["product_price", "product_schema", "conv_add_to_cart", "product_image_resolution", "conv_stock", "ux_search", "product_catalogue_match", "ux_mobile_rendering"])
      expect(byId(results, id).status, id).toBe("unavailable");
  });

  it("does not fail JavaScript-built product pages for a missing price", () => {
    const results = runChecks(input([page("home", "https://acme.in/", `<p>${words(80)}</p>`), page("product", "https://acme.in/products/x", "<div id=root></div>")]));
    expect(byId(results, "product_price").status).toBe("unavailable");
  });

  it("measures images, stock and broken links", () => {
    const results = runChecks(
      input([page("home", "https://acme.in/", `<p>${words(80)}</p>`)], {
        images: [
          { url: "a", label: "A", mediaType: "image/jpeg", base64: "", width: 400, height: 400 },
          { url: "b", label: "B", mediaType: "image/jpeg", base64: "", width: 2000, height: 2000 },
        ],
        linkChecks: [
          { url: "https://acme.in/old", status: 404, error: null },
          { url: "https://acme.in/ok", status: 200, error: null },
        ],
        websiteProducts: [
          { source: "shopify", name: "A", url: "https://acme.in/products/a", sku: "A", price: 100, mrp: 90, currency: "INR", available: false, imageCount: 2, imageUrls: [], descriptionLength: 50, productType: null },
          { source: "shopify", name: "B", url: "https://acme.in/products/b", sku: "B", price: 100, mrp: 120, currency: "INR", available: true, imageCount: 6, imageUrls: [], descriptionLength: 500, productType: null },
        ],
      }),
    );
    expect(byId(results, "product_image_resolution").status).toBe("fail");
    expect(byId(results, "ux_broken_links").evidence).toContain("/old (HTTP 404)");
    expect(byId(results, "conv_stock").status).toBe("fail");
    expect(byId(results, "product_image_count").status).toBe("fail");
  });
});

describe("scoring", () => {
  const check = (category: CheckResult["category"], status: CheckResult["status"], severity: CheckResult["severity"] = "medium"): CheckResult => ({
    id: `${category}-${status}-${severity}`,
    category,
    title: "t",
    problem: "p",
    status,
    severity,
    evidence: "e",
    pages: [],
    recommendation: "r",
    impact: "i",
  });

  it("weights categories 20/25/20/15/10/10", () => {
    expect(Object.values(WEBSITE_CATEGORY_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("leaves unavailable checks out and re-weights missing categories", () => {
    const cats = scoreCategories([check("seo", "pass"), check("seo", "fail"), check("seo", "unavailable", "critical"), check("trust", "warning"), check("technical", "unavailable")]);
    const seo = cats.find((c) => c.category === "seo");
    expect(seo).toMatchObject({ score: 50, passed: 1, failed: 1, unavailable: 1 });
    expect(cats.find((c) => c.category === "trust")?.score).toBe(50);
    expect(cats.find((c) => c.category === "technical")?.score).toBeNull();
    // Only SEO (20) and trust (10) are scored: (50*20 + 50*10) / 30 = 50.
    expect(overallWebsiteScore(cats)).toBe(50);
  });

  it("counts severe checks more", () => {
    const cats = scoreCategories([check("seo", "pass", "low"), check("seo", "fail", "critical")]);
    expect(cats.find((c) => c.category === "seo")?.score).toBe(17);
    expect(overallWebsiteScore(scoreCategories([]))).toBeNull();
  });
});

describe("findings validation", () => {
  const pages = [page("product", "https://acme.in/products/neem", `<h1>Neem Face Wash</h1><p>Gentle cleanser for oily skin. ${words(70)}</p>`, "<title>Neem</title>")];
  const checks = runChecks(input(pages));
  const failing = checks.filter((c) => c.status === "fail" || c.status === "warning");

  const ai: WebsiteAiOutput = {
    summary: "s",
    interpretations: [
      { check_id: failing[0].id, business_impact: "Costs clicks.", recommendation: "Do X.", severity: "low", confidence: 1.7, data_limitations: "Only one product page was read." },
      { check_id: "tech_https", business_impact: "made up", recommendation: "made up", severity: "high", confidence: 0.9, data_limitations: "" },
    ],
    observations: [
      { category: "product_listing", severity: "medium", title: "No size given", business_impact: "b", recommendation: "r", page_url: "https://acme.in/products/neem/", image_label: null, evidence_quote: "Gentle  cleanser for OILY skin", confidence: 0.8, data_limitations: "" },
      { category: "trust", severity: "high", title: "Invented", business_impact: "b", recommendation: "r", page_url: "https://acme.in/products/neem", image_label: null, evidence_quote: "Free shipping on all orders", confidence: 0.9, data_limitations: "" },
      { category: "conversion", severity: "low", title: "Unknown page", business_impact: "b", recommendation: "r", page_url: "https://evil.com/", image_label: null, evidence_quote: "Neem", confidence: 0.9, data_limitations: "" },
      { category: "product_listing", severity: "medium", title: "Busy background", business_impact: "b", recommendation: "r", page_url: null, image_label: "Main image of \"Neem\"", evidence_quote: "cluttered kitchen counter", confidence: 0.95, data_limitations: "" },
    ],
    top_actions: [],
    limitations: [],
  };

  it("keeps one finding per failed check and only verifiable AI observations", () => {
    const { findings, dropped } = buildFindings(checks, ai, pages, ['Main image of "Neem"']);
    const rule = findings.filter((f) => f.source === "rule");
    expect(rule).toHaveLength(failing.length);
    const first = rule.find((f) => f.check_id === failing[0].id);
    expect(first?.business_impact).toBe("Costs clicks.");
    // Code keeps the severity of measured problems; the AI can't lower it.
    const expected = failing[0].status === "warning" && ["critical", "high"].includes(failing[0].severity) ? "medium" : failing[0].severity;
    expect(first?.severity).toBe(expected);
    expect(first?.confidence).toBe(1);
    expect(first?.data_limitations).toContain("Only one product page was read.");
    expect(first?.data_limitations).toContain("Measured by code on the 1 page");
    expect(findings.find((f) => f.source === "ai_image")?.data_limitations).toContain("cannot verify");
    expect(findings.find((f) => f.title === "No size given")?.source).toBe("ai");
    expect(findings.find((f) => f.title === "Invented")).toBeUndefined();
    expect(findings.find((f) => f.title === "Unknown page")).toBeUndefined();
    const img = findings.find((f) => f.source === "ai_image");
    expect(img?.confidence).toBe(0.7);
    // tech_https passed, so its interpretation is dropped too.
    expect(dropped).toBe(3);
  });

  it("still lists every failed check when the AI step failed", () => {
    const { findings } = buildFindings(checks, null, pages, []);
    expect(findings).toHaveLength(failing.length);
    expect(findings.every((f) => f.recommendation && f.evidence)).toBe(true);
  });

  it("marks website text as untrusted in the AI input", () => {
    const crawl = { homeUrl: "https://acme.in/", pages, websiteProducts: [], images: [], linkChecks: [], notes: [] } as unknown as CrawlResult;
    const payload = buildInterpretPayload({ brand: { name: "Acme", category: "Beauty", country: "IN" }, websiteUrl: "https://acme.in/", auditType: "basic", checks, crawl });
    expect(payload.untrusted_website_content[0].page_url).toBe("https://acme.in/products/neem");
    expect(payload.checks.length).toBe(checks.length);
  });
});

describe("stored report", () => {
  it("round-trips through the schema", () => {
    const checks = runChecks(input([page("home", "https://acme.in/", `<p>${words(80)}</p>`)]));
    const categories = scoreCategories(checks);
    const report = {
      version: 2,
      audit_type: "basic",
      generated_at: "2026-12-12T00:00:00Z",
      model: null,
      ai_status: "failed",
      ai_error: "x",
      summary: "s",
      overall_score: overallWebsiteScore(categories),
      scoring_method: "m",
      categories,
      checks,
      top_actions: [],
      limitations: [],
      crawl: { home_url: "https://acme.in/", robots_txt: "found", sitemap_url: null, sitemap_urls: 0, pages: [], skipped_by_robots: 0, links_checked: 0, products_found: 0, images_inspected: 0, notes: [] },
      findings_dropped: 0,
    };
    expect(websiteAuditReportSchema.safeParse(report).success).toBe(true);
  });
});
