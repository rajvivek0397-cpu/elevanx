import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  addDays,
  followUpLabel,
  guessBrandCategory,
  marketplaceSearchLinks,
  measurePresence,
  nextFollowUp,
  normalizeWebsite,
  parseProspectGrid,
  todayInIndia,
} from "@/lib/domain/sales";
import { importRowsSchema, prospectInputSchema } from "@/lib/validation/sales";

const page = (o: Partial<{ hasAddToCart: boolean; marketplaceLinks: string[]; socialLinks: string[] }> = {}) => ({
  hasAddToCart: false,
  marketplaceLinks: [],
  socialLinks: [],
  ...o,
});

describe("measurePresence", () => {
  const now = new Date("2026-12-12T06:00:00Z");

  it("marks a brand with no website", () => {
    const p = measurePresence(null, null, now);
    expect(p.verdict).toBe("no_website");
    expect(p.checked_at).toBe(now.toISOString());
  });

  it("marks an unreachable website with the reason", () => {
    const p = measurePresence("https://x.in", null, now, "HTTP 500");
    expect(p.verdict).toBe("unreachable");
    expect(p.notes).toEqual(["HTTP 500"]);
  });

  it("finds a brochure website with no shop and no marketplace links", () => {
    const p = measurePresence("https://x.in", { pages: [page({ socialLinks: ["www.instagram.com"] })], websiteProducts: [], shopifyCatalog: false }, now);
    expect(p.verdict).toBe("not_selling_online");
    expect(p.social_links).toEqual(["instagram.com"]);
  });

  it("tells own store, marketplace only and both apart", () => {
    expect(measurePresence("https://x.in", { pages: [page({ hasAddToCart: true })], websiteProducts: [], shopifyCatalog: false }).verdict).toBe("own_store_only");
    expect(measurePresence("https://x.in", { pages: [page({ marketplaceLinks: ["www.amazon.in"] })], websiteProducts: [], shopifyCatalog: false }).verdict).toBe(
      "marketplaces_only",
    );
    const both = measurePresence("https://x.in", {
      pages: [page({ marketplaceLinks: ["amazon.in"] }), page({ marketplaceLinks: ["www.amazon.in", "flipkart.com"] })],
      websiteProducts: [{ price: 499 }, { price: null }],
      shopifyCatalog: true,
    });
    expect(both.verdict).toBe("selling_online");
    expect(both.marketplace_links).toEqual(["amazon.in", "flipkart.com"]);
    expect(both.products_with_price).toBe(1);
  });
});

describe("follow-ups", () => {
  it("adds days across month ends", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });

  it("gives today's date in India", () => {
    expect(todayInIndia(new Date("2026-12-11T20:00:00Z"))).toBe("2026-12-12");
  });

  it("labels due dates", () => {
    expect(followUpLabel(null, "2026-12-12")).toBeNull();
    expect(followUpLabel("2026-12-10", "2026-12-12")?.text).toBe("Overdue by 2 days");
    expect(followUpLabel("2026-12-11", "2026-12-12")?.text).toBe("Overdue by 1 day");
    expect(followUpLabel("2026-12-12", "2026-12-12")?.text).toBe("Due today");
    expect(followUpLabel("2026-12-15", "2026-12-12")?.text).toBe("In 3 days");
  });

  it("schedules the next draft from the last sent email", () => {
    const emails = [
      { step: 1, status: "sent" as const, wait_days: 0, sent_on: "2026-12-12" },
      { step: 2, status: "draft" as const, wait_days: 3, sent_on: null },
      { step: 3, status: "draft" as const, wait_days: 5, sent_on: null },
    ];
    expect(nextFollowUp(emails, "2026-12-12")).toEqual({ step: 2, due_on: "2026-12-15" });
    emails[1] = { ...emails[1], status: "sent", sent_on: "2026-12-16" };
    expect(nextFollowUp(emails, "2026-12-16")).toEqual({ step: 3, due_on: "2026-12-21" });
  });

  it("skips skipped emails and stops when no draft is left", () => {
    const emails = [
      { step: 1, status: "sent" as const, wait_days: 0, sent_on: "2026-12-12" },
      { step: 2, status: "skipped" as const, wait_days: 3, sent_on: null },
      { step: 3, status: "draft" as const, wait_days: 5, sent_on: null },
    ];
    expect(nextFollowUp(emails, "2026-12-13")).toEqual({ step: 3, due_on: "2026-12-17" });
    expect(nextFollowUp([{ step: 1, status: "sent", wait_days: 0, sent_on: "2026-12-12" }], "2026-12-13")).toBeNull();
  });

  it("makes the first unsent email due today", () => {
    expect(nextFollowUp([{ step: 1, status: "draft", wait_days: 0, sent_on: null }], "2026-12-12")).toEqual({ step: 1, due_on: "2026-12-12" });
  });
});

describe("parseProspectGrid", () => {
  it("reads the sample prospect list", () => {
    const text = readFileSync(new URL("./fixtures/sales-sample-prospects.csv", import.meta.url), "utf8");
    const grid = text
      .trim()
      .split("\n")
      .map((l) => l.split(","));
    const { rows, skipped, error } = parseProspectGrid(grid);
    expect(error).toBeNull();
    expect(rows.length).toBe(5);
    expect(skipped).toBe(1);
    expect(rows[0]).toMatchObject({ company_name: "Shree Steel Udyog", website_url: "https://shreesteel.example.in/", city: "Jaipur", contact_email: "owner@shreesteel.example.in" });
    expect(rows[2].website_url).toBeNull();
    expect(rows[3].contact_email).toBeNull();
    expect(importRowsSchema.safeParse({ rows }).success).toBe(true);
  });

  it("finds a header below title rows and maps other names", () => {
    const { rows } = parseProspectGrid([["Trade fair list 2026"], [], ["Brand Name", "Mobile", "Location"], ["Kala Prints", "98765 43210", "Surat"]]);
    expect(rows).toEqual([expect.objectContaining({ company_name: "Kala Prints", contact_phone: "98765 43210", city: "Surat" })]);
  });

  it("explains a missing company column", () => {
    expect(parseProspectGrid([["Website", "City"], ["a.in", "Pune"]]).error).toMatch(/Company/);
  });
});

describe("helpers", () => {
  it("normalises websites", () => {
    expect(normalizeWebsite("brand.in")).toBe("https://brand.in/");
    expect(normalizeWebsite("http://brand.in/shop")).toBe("http://brand.in/shop");
    expect(normalizeWebsite("not a site")).toBeNull();
    expect(normalizeWebsite(null)).toBeNull();
  });

  it("guesses a brand category", () => {
    expect(guessBrandCategory("stainless steel kitchenware")).toBe("Home & Kitchen");
    expect(guessBrandCategory("handloom sarees")).toBe("Fashion & Apparel");
    expect(guessBrandCategory(null)).toBe("Other");
  });

  it("builds marketplace search links without fetching anything", () => {
    expect(marketplaceSearchLinks("Shree Steel")[0].url).toBe("https://www.amazon.in/s?k=Shree%20Steel");
  });

  it("validates a typed-in prospect", () => {
    const ok = prospectInputSchema.safeParse({ company_name: "Kala Prints", website_url: "kalaprints.in", contact_email: "" });
    expect(ok.success && ok.data.website_url).toBe("https://kalaprints.in");
    expect(prospectInputSchema.safeParse({ company_name: "K", contact_email: "nope" }).success).toBe(false);
  });
});
