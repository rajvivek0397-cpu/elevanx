import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { extractPage, productsFromShopifyFeed, isProductPath, toNumber } from "@/lib/audit-engine/extract";
import { isPrivateAddress } from "@/lib/audit-engine/safe-fetch";
import { analysePricing, discountPct } from "@/lib/domain/audit-pricing";
import { canRunAudit, isStalledRun, STALE_RUN_MS } from "@/lib/domain/audits";
import { auditModelOutputSchema, auditReportSchema, overallScore, scoreBand, type AuditModelOutput } from "@/lib/validation/audit-report";
import { auditRequestSchema } from "@/lib/validation/audit";

const HTML = `<!doctype html><html><head>
<title>Acme Naturals – Ayurvedic skincare</title>
<meta name="description" content="Clean skincare made in India">
<meta property="og:image" content="/og.jpg">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Product","name":"Neem Face Wash","sku":"NFW-100","image":["/a.jpg","/b.jpg"],"description":"Gentle face wash","offers":{"@type":"Offer","price":"249","priceCurrency":"INR","availability":"https://schema.org/InStock"}}]}</script>
<script>var tracking = "add to cart";</script>
</head><body>
<h1>Acme Naturals</h1><h2>Bestsellers</h2>
<img src="/hero.jpg" alt="Hero" width="1200" height="600"><img src="/p1.jpg">
<a href="/products/neem-face-wash">Neem Face Wash</a>
<a href="/pages/refund-policy">Refunds</a><a href="/pages/contact">Contact us</a>
<a href="https://www.amazon.in/dp/B0TEST">Buy on Amazon</a><a href="https://instagram.com/acme">Instagram</a>
<p>Neem Face Wash ₹249 MRP ₹299. Rose Toner sold out.</p>
<button>Add to cart</button>
<p>Call +91 98765 43210</p>
</body></html>`;

describe("extractPage", () => {
  const page = extractPage(HTML, "https://acme.in/", 200);

  it("reads meta, headings and images", () => {
    expect(page.title).toBe("Acme Naturals – Ayurvedic skincare");
    expect(page.metaDescription).toBe("Clean skincare made in India");
    expect(page.ogImage).toBe("https://acme.in/og.jpg");
    expect(page.h1).toEqual(["Acme Naturals"]);
    expect(page.images).toHaveLength(2);
    expect(page.imagesWithoutAlt).toBe(1);
  });

  it("finds product, policy, marketplace and social links", () => {
    expect(page.productLinks).toEqual(["https://acme.in/products/neem-face-wash"]);
    expect(page.policyLinks.returns).toBe("https://acme.in/pages/refund-policy");
    expect(page.policyLinks.contact).toBe("https://acme.in/pages/contact");
    expect(page.policyLinks.shipping).toBeNull();
    expect(page.marketplaceLinks).toEqual(["amazon.in"]);
    expect(page.socialLinks).toEqual(["instagram.com"]);
  });

  it("detects commerce signals without reading script text", () => {
    expect(page.hasAddToCart).toBe(true);
    expect(page.outOfStockMentions).toBe(1);
    expect(page.contactSignals.phone).toBe(true);
    expect(page.textExcerpt).not.toContain("tracking");
    expect(page.priceMentions).toContain("₹249");
  });

  it("parses JSON-LD products inside @graph", () => {
    expect(page.jsonLdProducts).toHaveLength(1);
    expect(page.jsonLdProducts[0]).toMatchObject({ name: "Neem Face Wash", sku: "NFW-100", price: 249, currency: "INR", available: true, imageCount: 2 });
    expect(page.jsonLdProducts[0].imageUrls[0]).toBe("https://acme.in/a.jpg");
  });

  it("survives malformed JSON-LD", () => {
    const p = extractPage('<script type="application/ld+json">{not json</script><p>x</p>', "https://acme.in/", 200);
    expect(p.jsonLdProducts).toEqual([]);
  });
});

describe("helpers", () => {
  it("recognises product paths", () => {
    expect(isProductPath("/products/neem")).toBe(true);
    expect(isProductPath("/p/123")).toBe(true);
    expect(isProductPath("/collections/all")).toBe(false);
  });
  it("parses rupee amounts", () => {
    expect(toNumber("₹1,299.50")).toBe(1299.5);
    expect(toNumber("Rs. 99")).toBe(99);
    expect(toNumber("")).toBeNull();
    expect(toNumber("abc")).toBeNull();
  });
});

describe("productsFromShopifyFeed", () => {
  it("returns one entry per variant with price and compare-at MRP", () => {
    const products = productsFromShopifyFeed(
      {
        products: [
          {
            title: "Neem Face Wash",
            handle: "neem-face-wash",
            body_html: "<p>Gentle <b>neem</b> wash</p>",
            product_type: "Face Wash",
            images: [{ src: "https://cdn.shopify.com/a.jpg" }],
            variants: [
              { title: "100 ml", sku: "NFW-100", price: "249.00", compare_at_price: "299.00", available: true },
              { title: "200 ml", sku: "NFW-200", price: "399.00", compare_at_price: null, available: false },
            ],
          },
        ],
      },
      "https://acme.in",
    );
    expect(products).toHaveLength(2);
    expect(products[0]).toMatchObject({ name: "Neem Face Wash (100 ml)", sku: "NFW-100", price: 249, mrp: 299, available: true, url: "https://acme.in/products/neem-face-wash", descriptionLength: 16 });
    expect(products[1]).toMatchObject({ mrp: null, available: false });
  });
  it("ignores anything that is not a feed", () => {
    expect(productsFromShopifyFeed({ nope: true }, "https://acme.in")).toEqual([]);
    expect(productsFromShopifyFeed(null, "https://acme.in")).toEqual([]);
  });
});

describe("isPrivateAddress", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"])(
    "blocks %s",
    (ip) => expect(isPrivateAddress(ip)).toBe(true),
  );
  it.each(["8.8.8.8", "104.16.1.1", "2606:4700::1111"])("allows %s", (ip) => expect(isPrivateAddress(ip)).toBe(false));
});

describe("analysePricing", () => {
  const web = productsFromShopifyFeed(
    {
      products: [
        { title: "Neem Face Wash", handle: "nfw", images: [], variants: [{ sku: "nfw 100", price: "259", compare_at_price: "299", available: true }] },
        { title: "Rose Toner", handle: "rt", images: [], variants: [{ sku: "", price: "199", compare_at_price: null, available: true }] },
        { title: "Kesar Cream", handle: "kc", images: [], variants: [{ sku: "KC-50", price: "650", compare_at_price: "599", available: true }] },
      ],
    },
    "https://acme.in",
  );
  const catalogue = [
    { sku: "NFW-100", name: "Neem Face Wash 100ml", category: "Face", mrp: 299, selling_price: 249 },
    { sku: "RT-1", name: "Rose Toner", category: "Toner", mrp: 249, selling_price: 199 },
    { sku: "ZZ-9", name: "Not on site", category: null, mrp: 100, selling_price: 90 },
  ];
  const result = analysePricing(web, catalogue);

  it("matches by SKU, then by name", () => {
    expect(result.matches.map((m) => [m.sku, m.matchedBy])).toEqual([
      ["NFW-100", "sku"],
      ["RT-1", "name"],
    ]);
    expect(result.unmatchedCatalogueSkus).toBe(1);
  });

  it("flags price differences and hidden MRP", () => {
    expect(result.matches[0].issues[0]).toContain("₹259 differs from catalogue selling price ₹249");
    expect(result.matches[1].issues[0]).toContain("no MRP");
    expect(result.mismatches).toBe(2);
  });

  it("flags website prices above MRP and summarises discounts", () => {
    expect(result.websiteAboveMrp).toEqual([{ name: "Kesar Cream", url: "https://acme.in/products/kc", price: 650, mrp: 599 }]);
    expect(result.websiteWithoutMrp).toBe(2);
    expect(result.websiteDiscount).toEqual({ min: 13.4, max: 13.4, median: 13.4 });
    expect(discountPct(299, 249)).toBe(16.7);
  });
});

describe("audit jobs", () => {
  const now = Date.now();
  it("lets queued, failed and stalled jobs run", () => {
    expect(canRunAudit({ status: "queued", started_at: null }, now)).toBe(true);
    expect(canRunAudit({ status: "failed", started_at: null }, now)).toBe(true);
    expect(canRunAudit({ status: "completed", started_at: null }, now)).toBe(false);
    expect(canRunAudit({ status: "running", started_at: new Date(now - 60_000).toISOString() }, now)).toBe(false);
    const old = { status: "running", started_at: new Date(now - STALE_RUN_MS - 1).toISOString() };
    expect(isStalledRun(old, now)).toBe(true);
    expect(canRunAudit(old, now)).toBe(true);
  });

  it("defaults the audit type to basic and rejects unknown types", () => {
    const base = { brand_id: "3f1c2b8e-4a5d-4c6e-9f7a-1b2c3d4e5f60", website_url: "acme.in" };
    expect(auditRequestSchema.parse(base).audit_type).toBe("basic");
    expect(auditRequestSchema.parse({ ...base, audit_type: "advanced" }).audit_type).toBe("advanced");
    expect(auditRequestSchema.safeParse({ ...base, audit_type: "premium" }).success).toBe(false);
  });
});

describe("audit report", () => {
  const area = (score: number | null, assessed = true) => ({ assessed, score, summary: "s", findings: [] });
  const output: AuditModelOutput = {
    summary: "x",
    areas: { website_ux: area(80), product_content: area(50), image_quality: area(61), pricing_strategy: area(null, false), marketplace_readiness: area(40) },
    sales_leakage_signals: [],
    top_actions: [{ title: "t", detail: "d", area: "image_quality", impact: "high", effort: "low" }],
    limitations: [],
  };

  it("averages only assessed areas", () => {
    expect(overallScore(output.areas)).toBe(58);
    expect(overallScore({ ...output.areas, website_ux: area(null, false), product_content: area(null, false), image_quality: area(null, false), marketplace_readiness: area(null, false) })).toBeNull();
  });

  it("bands scores", () => {
    expect([scoreBand(80), scoreBand(60), scoreBand(10), scoreBand(null)]).toEqual(["good", "fair", "poor", "none"]);
  });

  it("rejects out-of-range scores and validates stored reports", () => {
    expect(auditModelOutputSchema.safeParse({ ...output, areas: { ...output.areas, website_ux: area(140) } }).success).toBe(false);
    const stored = {
      ...output,
      version: 1,
      audit_type: "basic",
      models: { extraction: "claude-haiku-5-5", analysis: "claude-opus-5-5" },
      generated_at: new Date().toISOString(),
      evidence: { pages: [], website_products_found: 0, catalogue_products: 0, matched_products: 0, price_mismatches: 0, images_reviewed: 0, shopify_catalog: false },
    };
    expect(auditReportSchema.safeParse(stored).success).toBe(true);
    expect(auditReportSchema.safeParse({ ...stored, version: 2 }).success).toBe(false);
  });
});
