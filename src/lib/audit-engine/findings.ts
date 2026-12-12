// Validation step: turns rule checks and Claude's answer into findings.
// Pure code, unit-testable.
// - Every failed or warning check becomes a finding with the rule's
//   measured evidence. Claude's wording is used only for checks that
//   really failed or warned; otherwise the rule's own wording is used.
// - An extra AI observation is kept only if it names a page that was
//   crawled and its quoted evidence is really on that page (or it names an
//   image that was inspected). Everything else is dropped and counted.

import type { CheckResult, WebsiteAiOutput, WebsiteFinding } from "@/lib/validation/website-audit";
import type { Severity } from "@/lib/validation/audit-report";
import type { CrawledPage } from "./crawl";

const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const MAX_OBSERVATIONS = 8;
/** Image observations can't be checked by code, so their confidence is capped. */
const IMAGE_CONFIDENCE_CAP = 0.7;

const clamp01 = (n: number) => (Number.isFinite(n) ? Math.min(1, Math.max(0, Math.round(n * 100) / 100)) : null);
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
export const normaliseText = (s: string) =>
  s
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim();

/** All text the crawler read on a page, for checking AI quotes against. */
export function pageTextForVerification(page: CrawledPage): string {
  const e = page.evidence;
  if (!e) return "";
  return normaliseText([e.title, e.metaDescription, ...e.h1, ...e.headings, e.textExcerpt, ...e.images.map((i) => i.alt ?? "")].filter(Boolean).join(" \n "));
}

export function buildFindings(
  checks: CheckResult[],
  ai: WebsiteAiOutput | null,
  pages: CrawledPage[],
  imageLabels: string[],
): { findings: WebsiteFinding[]; dropped: number } {
  const findings: WebsiteFinding[] = [];
  const failing = checks.filter((c) => c.status === "fail" || c.status === "warning");
  const byCheck = new Map((ai?.interpretations ?? []).map((i) => [i.check_id, i]));
  const pagesRead = pages.filter((p) => p.evidence).length;
  const ruleLimit = `Measured by code on the ${pagesRead} page${pagesRead === 1 ? "" : "s"} the audit read; pages it did not read were not checked.`;
  const limit = (aiText: string | undefined, fallback: string) => cut([aiText?.trim(), fallback].filter(Boolean).join(" "), 1000);

  for (const c of failing) {
    const i = byCheck.get(c.id);
    findings.push({
      check_id: c.id,
      category: c.category,
      // Code decides the severity of measured problems; a warning is never above medium.
      severity: c.status === "warning" && SEVERITY_RANK[c.severity] < SEVERITY_RANK.medium ? "medium" : c.severity,
      title: cut(c.problem, 200),
      business_impact: cut(i?.business_impact?.trim() || c.impact, 2000),
      recommendation: cut(i?.recommendation?.trim() || c.recommendation, 2000),
      evidence: cut(c.evidence, 4000),
      page_url: c.pages[0] ?? null,
      source: "rule",
      confidence: i ? clamp01(i.confidence) : null,
      data_limitations: limit(i?.data_limitations, ruleLimit),
    });
  }

  let dropped = (ai?.interpretations ?? []).filter((i) => !failing.some((c) => c.id === i.check_id)).length;
  const pageByUrl = new Map<string, CrawledPage>();
  for (const p of pages) if (p.evidence) pageByUrl.set(p.url.replace(/\/$/, ""), p);
  const labels = new Set(imageLabels);

  let kept = 0;
  for (const o of ai?.observations ?? []) {
    if (kept >= MAX_OBSERVATIONS) {
      dropped++;
      continue;
    }
    const quote = normaliseText(o.evidence_quote ?? "");
    if (!o.title?.trim() || quote.length < 3) {
      dropped++;
      continue;
    }
    if (o.image_label && labels.has(o.image_label)) {
      const conf = clamp01(o.confidence);
      findings.push({
        check_id: null,
        category: o.category,
        severity: o.severity,
        title: cut(o.title.trim(), 200),
        business_impact: cut(o.business_impact.trim(), 2000) || null,
        recommendation: cut(o.recommendation.trim(), 2000) || null,
        evidence: cut(`${o.image_label}: ${o.evidence_quote.trim()}`, 4000),
        page_url: null,
        source: "ai_image",
        confidence: conf === null ? null : Math.min(conf, IMAGE_CONFIDENCE_CAP),
        data_limitations: limit(o.data_limitations, "AI judgement from one downloaded photo; code cannot verify it."),
      });
      kept++;
      continue;
    }
    const page = o.page_url ? pageByUrl.get(o.page_url.replace(/\/$/, "")) : undefined;
    if (!page || !pageTextForVerification(page).includes(quote)) {
      dropped++;
      continue;
    }
    findings.push({
      check_id: null,
      category: o.category,
      severity: o.severity,
      title: cut(o.title.trim(), 200),
      business_impact: cut(o.business_impact.trim(), 2000) || null,
      recommendation: cut(o.recommendation.trim(), 2000) || null,
      evidence: cut(`On ${page.url}: "${o.evidence_quote.trim()}"`, 4000),
      page_url: page.url,
      source: "ai",
      confidence: clamp01(o.confidence),
      data_limitations: limit(o.data_limitations, "AI interpretation of the quoted page text; the quote was verified, the judgement was not measured."),
    });
    kept++;
  }

  findings.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || (a.source === "rule" ? 0 : 1) - (b.source === "rule" ? 0 : 1));
  return { findings, dropped };
}
