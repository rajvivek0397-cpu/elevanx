// Pure helpers for the crawler: robots.txt rules, sitemap parsing and
// choosing which pages to read. No network access, so all unit-testable.

import { isProductPath } from "./extract";
import type { CrawlPageType } from "@/lib/validation/website-audit";

// ---------------------------------------------------------------------------
// robots.txt
// ---------------------------------------------------------------------------

type Rule = { allow: boolean; path: string };
export type RobotsRules = { rules: Rule[]; sitemaps: string[] };

/** Parses robots.txt and keeps the group for our crawler, or the "*" group. */
export function parseRobots(text: string, agentToken: string): RobotsRules {
  const token = agentToken.toLowerCase();
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  const sitemaps: string[] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/).slice(0, 5000)) {
    const line = raw.replace(/#.*$/, "").trim();
    const m = line.match(/^([a-z-]+)\s*:\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "sitemap") {
      if (value) sitemaps.push(value);
      continue;
    }
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (key === "allow" || key === "disallow") {
      // An empty Disallow means "allow everything".
      if (value) current.rules.push({ allow: key === "allow", path: value });
    }
  }
  const ours = groups.filter((g) => g.agents.some((a) => a !== "*" && token.includes(a)));
  const chosen = ours.length ? ours : groups.filter((g) => g.agents.includes("*"));
  return { rules: chosen.flatMap((g) => g.rules), sitemaps };
}

function ruleMatches(rulePath: string, path: string): boolean {
  const anchored = rulePath.endsWith("$");
  const body = anchored ? rulePath.slice(0, -1) : rulePath;
  const pattern = body
    .split("*")
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${pattern}${anchored ? "$" : ""}`).test(path);
}

/** Longest matching rule wins; Allow wins a tie. No rules means allowed. */
export function isAllowedByRobots(robots: RobotsRules | null, url: string): boolean {
  if (!robots || !robots.rules.length) return true;
  let path: string;
  try {
    const u = new URL(url);
    path = `${u.pathname}${u.search}`;
  } catch {
    return false;
  }
  let best: Rule | null = null;
  for (const r of robots.rules) {
    if (!ruleMatches(r.path, path)) continue;
    const len = r.path.replace(/[*$]/g, "").length;
    const bestLen = best ? best.path.replace(/[*$]/g, "").length : -1;
    if (len > bestLen || (len === bestLen && r.allow && best && !best.allow)) best = r;
  }
  return best ? best.allow : true;
}

// ---------------------------------------------------------------------------
// Sitemaps
// ---------------------------------------------------------------------------

export type ParsedSitemap = { kind: "index" | "urlset"; locs: string[] };

/** Reads <loc> entries from a sitemap or sitemap index. */
export function parseSitemap(xml: string, maxLocs = 2000): ParsedSitemap {
  const kind = /<sitemapindex[\s>]/i.test(xml) ? "index" : "urlset";
  const locs: string[] = [];
  const re = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) && locs.length < maxLocs) {
    const loc = m[1].replace(/&amp;/g, "&").trim();
    if (/^https?:\/\//i.test(loc)) locs.push(loc);
  }
  return { kind, locs };
}

/** In a sitemap index, prefer the product, collection and page sitemaps. */
export function rankChildSitemaps(locs: string[], max = 3): string[] {
  const score = (u: string) => (/product/i.test(u) ? 0 : /collection|categor/i.test(u) ? 1 : /page/i.test(u) ? 2 : 3);
  return [...locs].sort((a, b) => score(a) - score(b)).slice(0, max);
}

// ---------------------------------------------------------------------------
// Page types and selection
// ---------------------------------------------------------------------------

export type PolicyKind = "returns" | "shipping" | "privacy" | "terms";

/** Blog and news posts often mention policies or help in their titles; they are never treated as policy pages. */
const ARTICLE_PATH = /\/(blogs?|news|articles?|stories|journal|posts?)(\/|$)/;
const segments = (pathname: string) => pathname.toLowerCase().split("/").filter(Boolean);

export function policyKindOf(pathname: string): PolicyKind | null {
  if (ARTICLE_PATH.test(pathname.toLowerCase())) return null;
  const segs = segments(pathname);
  if (segs.length > 3) return null;
  const last = segs.at(-1) ?? "";
  const tail = segs.slice(-2).join("/");
  if (/^(returns?|refunds?|exchanges?|cancellations?)([-_].*)?$|(return|refund|exchange|cancellation)[-_]?polic/.test(last) || /^(returns?|refunds?)$/.test(tail)) return "returns";
  if (/^(shipping|delivery)([-_].*)?$|(shipping|delivery)[-_]?polic/.test(last)) return "shipping";
  if (/^privacy([-_].*)?$|privacy[-_]?polic/.test(last)) return "privacy";
  if (/^(terms|tos|conditions)([-_].*)?$|terms[-_]of[-_]|terms[-_]and[-_]/.test(last)) return "terms";
  return null;
}

export function classifyUrl(url: string, homeUrl: string): CrawlPageType {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "other";
  }
  const p = u.pathname.toLowerCase();
  if (u.toString() === homeUrl || p === "/" || p === "") return "home";
  if (isProductPath(p)) return "product";
  if (ARTICLE_PATH.test(p)) return "other";
  if (policyKindOf(p)) return "policy";
  const segs = segments(p);
  if (segs.some((x) => /^contact/.test(x))) return "contact";
  if (segs.some((x) => /^(about|our-story)/.test(x))) return "about";
  if (segs.some((x) => /^(faqs?|help|help-cent(er|re))([-_].*)?$/.test(x))) return "faq";
  if (/\/(collections?|category|categories|c|shop)(\/|$)/.test(p)) return "category";
  return "other";
}

export type PageTarget = { url: string; type: CrawlPageType; policy?: PolicyKind };

export const PAGE_LIMITS = { product: 4, category: 2, total: 11 } as const;

/**
 * Picks up to PAGE_LIMITS.total pages besides the home page: products,
 * categories, one page per policy, contact, about and FAQ. Links found on
 * the home page come first, then the sitemap, then the product feed.
 */
export function pickPages(
  homeUrl: string,
  sources: { policyLinks: Record<string, string | null>; homeLinks: string[]; sitemap: string[]; feed: string[] },
): PageTarget[] {
  const origin = new URL(homeUrl).origin;
  const seen = new Set<string>([homeUrl, `${origin}/`]);
  const out: PageTarget[] = [];
  const counts: Partial<Record<CrawlPageType, number>> = {};
  const policies = new Set<PolicyKind>();
  const limit: Partial<Record<CrawlPageType, number>> = { product: PAGE_LIMITS.product, category: PAGE_LIMITS.category, contact: 1, about: 1, faq: 1, policy: 4 };

  const add = (raw: string | null | undefined, forced?: CrawlPageType, forcedPolicy?: PolicyKind) => {
    if (!raw || out.length >= PAGE_LIMITS.total) return;
    let u: URL;
    try {
      u = new URL(raw);
    } catch {
      return;
    }
    if (u.origin !== origin) return;
    u.hash = "";
    u.search = "";
    const url = u.toString();
    if (seen.has(url)) return;
    const type = forced ?? classifyUrl(url, homeUrl);
    if (type === "home" || type === "other") return;
    if ((counts[type] ?? 0) >= (limit[type] ?? 0)) return;
    let policy: PolicyKind | undefined;
    if (type === "policy") {
      policy = forcedPolicy ?? policyKindOf(u.pathname) ?? undefined;
      if (!policy || policies.has(policy)) return;
      policies.add(policy);
    }
    seen.add(url);
    counts[type] = (counts[type] ?? 0) + 1;
    out.push({ url, type, ...(policy ? { policy } : {}) });
  };

  // Policy and contact links the home page labels as such (e.g. a footer
  // link "Refunds" pointing at /pages/policy-2) are the most reliable.
  const labelled: [string, CrawlPageType, PolicyKind?][] = [
    ["returns", "policy", "returns"],
    ["shipping", "policy", "shipping"],
    ["privacy", "policy", "privacy"],
    ["terms", "policy", "terms"],
    ["contact", "contact"],
    ["about", "about"],
  ];
  for (const [key, type, policy] of labelled) add(sources.policyLinks[key], type, policy);
  for (const u of sources.homeLinks) if (classifyUrl(u, homeUrl) === "product") add(u);
  for (const u of sources.sitemap) if (classifyUrl(u, homeUrl) === "product") add(u);
  for (const u of sources.feed) add(u, "product");
  for (const u of [...sources.homeLinks, ...sources.sitemap]) add(u);
  return out;
}
