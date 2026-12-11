import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("node:dns/promises", () => ({
  lookup: vi.fn(async (host: string) => (host === "internal.acme.in" ? [{ address: "10.0.0.5", family: 4 }] : [{ address: "104.16.1.1", family: 4 }])),
}));

import { collectSiteEvidence } from "@/lib/audit-engine/collect";
import { FetchBlockedError } from "@/lib/audit-engine/safe-fetch";

const HOME = `<html><head><title>Acme</title></head><body><h1>Acme</h1>
<a href="/products/neem">Neem</a><button>Add to cart</button></body></html>`;
const PRODUCT = `<html><head><title>Neem Face Wash</title></head><body><h1>Neem Face Wash</h1><img src="/p.jpg" alt="Neem"></body></html>`;
const FEED = {
  products: [{ title: "Neem", handle: "neem", body_html: "Gentle", images: [{ src: "https://cdn.shopify.com/neem.jpg" }], variants: [{ sku: "N-1", price: "249", compare_at_price: "299", available: true }] }],
};
const JPEG = new Uint8Array(4000).fill(255);

function mockFetch(routes: Record<string, () => Response>) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL | string) => {
      const url = input.toString();
      calls.push(url);
      const key = Object.keys(routes).find((k) => url.startsWith(k));
      return key ? routes[key]() : new Response("not found", { status: 404, headers: { "content-type": "text/html" } });
    }),
  );
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("collectSiteEvidence", () => {
  it("reads the home page, the Shopify feed, product pages and images", async () => {
    const calls = mockFetch({
      "https://acme.in/products.json": () => Response.json(FEED),
      "https://acme.in/products/neem": () => new Response(PRODUCT, { headers: { "content-type": "text/html" } }),
      "https://cdn.shopify.com/neem.jpg": () => new Response(JPEG, { headers: { "content-type": "image/jpeg" } }),
      "https://acme.in/p.jpg": () => new Response(JPEG, { headers: { "content-type": "image/jpeg" } }),
      "https://acme.in/": () => new Response(HOME, { headers: { "content-type": "text/html; charset=utf-8" } }),
    });
    const ev = await collectSiteEvidence("https://acme.in/");
    expect(ev.shopifyCatalog).toBe(true);
    expect(ev.websiteProducts).toHaveLength(1);
    expect(ev.pages.map((p) => p.url)).toEqual(["https://acme.in/", "https://acme.in/products/neem"]);
    expect(ev.images.map((i) => i.url)).toEqual(["https://cdn.shopify.com/neem.jpg", "https://acme.in/p.jpg"]);
    expect(ev.images[0].mediaType).toBe("image/jpeg");
    expect(calls).toContain("https://cdn.shopify.com/neem.jpg?width=1200");
  });

  it("follows redirects but refuses ones that lead to a private address", async () => {
    mockFetch({
      "https://acme.in/": () => new Response(null, { status: 301, headers: { location: "https://internal.acme.in/" } }),
    });
    await expect(collectSiteEvidence("https://acme.in/")).rejects.toBeInstanceOf(FetchBlockedError);
  });

  it("refuses localhost and non-web ports outright", async () => {
    mockFetch({});
    await expect(collectSiteEvidence("http://localhost/")).rejects.toThrow(/Private addresses/);
    await expect(collectSiteEvidence("https://acme.in:8080/")).rejects.toThrow(/standard web ports/);
  });

  it("reports an error page as a failure", async () => {
    mockFetch({ "https://acme.in/": () => new Response("down", { status: 503, headers: { "content-type": "text/html" } }) });
    await expect(collectSiteEvidence("https://acme.in/")).rejects.toThrow(/HTTP 503/);
  });
});
