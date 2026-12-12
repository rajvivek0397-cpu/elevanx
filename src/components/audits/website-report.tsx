import type { ReactNode } from "react";
import { CheckCircle2, CircleDashed, ExternalLink, Loader2, MinusCircle, XCircle } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { BAND, SEVERITY_LABEL, SEVERITY_TONE } from "./report";
import { scoreBand } from "@/lib/validation/audit-report";
import {
  AUDIT_STAGE_LABELS,
  WEBSITE_CATEGORY_DESCRIPTIONS,
  WEBSITE_CATEGORY_KEYS,
  WEBSITE_CATEGORY_LABELS,
  type AuditStage,
  type CheckResult,
  type CheckStatus,
  type WebsiteAuditReport,
  type WebsiteCategoryKey,
} from "@/lib/validation/website-audit";
import type { AuditFindingRow } from "@/lib/services/audits";

// Pieces of the Website Audit report, shared by the agency page and the
// client portal. Server components; staff-only controls are passed in.

const STEPS: AuditStage[] = ["crawling", "checking", "analysing", "scoring", "saving"];

/** Where a running audit is, from the stage and progress saved on the job. */
export function AuditProgress({ stage, progress }: { stage: AuditStage | null; progress: number }) {
  const current = stage && STEPS.includes(stage) ? STEPS.indexOf(stage) : -1;
  return (
    <div className="space-y-3">
      <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Audit progress">
        <div className="h-full rounded-full bg-brand-500 transition-all" style={{ width: `${Math.max(3, progress)}%` }} />
      </div>
      <ol className="grid gap-2 text-xs sm:grid-cols-5">
        {STEPS.map((s, i) => (
          <li key={s} className={cn("flex items-center gap-1.5", i < current ? "text-emerald-700" : i === current ? "font-semibold text-navy-900" : "text-muted")}>
            {i < current ? <CheckCircle2 className="size-3.5" aria-hidden /> : i === current ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <CircleDashed className="size-3.5" aria-hidden />}
            {AUDIT_STAGE_LABELS[s]}
          </li>
        ))}
      </ol>
    </div>
  );
}

type ScoreRow = { category: WebsiteCategoryKey; weight: number; score: number | null; passed: number; warnings: number; failed: number; unavailable: number };

export function CategoryScores({ categories }: { categories: ScoreRow[] }) {
  const byKey = new Map(categories.map((c) => [c.category, c]));
  return (
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {WEBSITE_CATEGORY_KEYS.map((key) => {
        const c = byKey.get(key);
        const score = c?.score ?? null;
        const band = BAND[scoreBand(score)];
        return (
          <li key={key} className="rounded-2xl border border-line bg-white p-4">
            <div className="flex items-baseline justify-between gap-2">
              <a href={`#cat-${key}`} className="text-sm font-semibold text-navy-900 hover:text-brand-600">
                {WEBSITE_CATEGORY_LABELS[key]}
              </a>
              <span className="text-xs text-muted">{c?.weight ?? 0}% weight</span>
            </div>
            <p className="mt-2 flex items-baseline gap-2">
              <span className="font-display text-3xl font-extrabold text-navy-900">{score ?? "–"}</span>
              <span className={cn("inline-flex items-center gap-1 text-xs font-medium", band.text)}>
                <band.Icon className="size-3.5" aria-hidden /> {score === null ? "Not checked" : band.label}
              </span>
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
              <div className={cn("h-full rounded-full", band.bar)} style={{ width: `${score ?? 0}%` }} />
            </div>
            {c ? (
              <p className="mt-2 text-xs text-muted">
                {c.passed} passed · {c.warnings} warnings · {c.failed} failed{c.unavailable ? ` · ${c.unavailable} not checked` : ""}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

const SOURCE_LABEL: Record<AuditFindingRow["source"], { label: string; tone: BadgeTone; basis: string }> = {
  rule: { label: "Measured by rule check", tone: "blue", basis: "Observed fact (measured by code)" },
  ai: { label: "AI observation · quote verified", tone: "navy", basis: "AI interpretation of quoted page text" },
  ai_image: { label: "AI observation · image", tone: "neutral", basis: "AI estimate from a product photo" },
};

/** Short, stable id for a finding in the report (F-01, F-02...). */
export const findingId = (f: Pick<AuditFindingRow, "position">) => `F-${String(f.position + 1).padStart(2, "0")}`;

/** Confidence in words. Rule findings are measured, so their confidence is high. */
export function confidenceLevel(f: Pick<AuditFindingRow, "source" | "confidence">): string {
  if (f.source === "rule") return "High (measured)";
  if (f.confidence === null) return "Not rated";
  const pct = Math.round(f.confidence * 100);
  return `${f.confidence >= 0.8 ? "High" : f.confidence >= 0.5 ? "Medium" : "Low"} (AI ${pct}%)`;
}

export function FindingCard({ finding, controls }: { finding: AuditFindingRow; controls?: ReactNode }) {
  const rejected = finding.review_status === "rejected";
  return (
    <li className={cn("break-inside-avoid py-4 first:pt-0 last:pb-0", rejected && "opacity-60")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-muted">{findingId(finding)}</span>
        <Badge tone={SEVERITY_TONE[finding.severity]}>{SEVERITY_LABEL[finding.severity]}</Badge>
        <p className={cn("font-semibold text-navy-900", rejected && "line-through")}>{finding.title}</p>
        <Badge tone={SOURCE_LABEL[finding.source].tone}>{SOURCE_LABEL[finding.source].label}</Badge>
        <span className="text-xs text-muted">Confidence: {confidenceLevel(finding)}</span>
        {finding.edited ? <span className="text-xs text-muted">· edited by ElevanX</span> : null}
        {rejected ? <Badge tone="red">Hidden from client</Badge> : null}
      </div>
      <p className="mt-1.5 text-xs text-muted">
        <span className="font-semibold text-navy-700">Evidence:</span> {finding.evidence}
        {finding.page_url ? (
          <a href={finding.page_url} target="_blank" rel="noreferrer noopener" className="ml-1 inline-flex items-center gap-0.5 text-brand-600 hover:text-brand-700 print:hidden">
            open page <ExternalLink className="size-3" aria-hidden />
          </a>
        ) : null}
      </p>
      {finding.business_impact ? (
        <p className="mt-1.5 text-sm text-navy-800">
          <span className="font-semibold text-navy-900">Why it matters:</span> {finding.business_impact}
        </p>
      ) : null}
      {finding.recommendation ? (
        <p className="mt-1.5 text-sm text-navy-800">
          <span className="font-semibold text-brand-700">Fix:</span> {finding.recommendation}
        </p>
      ) : null}
      <p className="mt-1.5 text-xs text-muted">
        <span className="font-semibold text-navy-700">Basis:</span> {SOURCE_LABEL[finding.source].basis}
        {finding.page_url ? <span className="hidden break-all print:inline"> · Source: {finding.page_url}</span> : null}
        {finding.data_limitations ? (
          <>
            {" "}
            · <span className="font-semibold text-navy-700">Limitations:</span> {finding.data_limitations}
          </>
        ) : null}
      </p>
      {controls ? <div className="mt-2 print:hidden">{controls}</div> : null}
    </li>
  );
}

/** Findings grouped by category, most severe first within each. */
export function FindingsByCategory({ findings, controls }: { findings: AuditFindingRow[]; controls?: (f: AuditFindingRow) => ReactNode }) {
  return (
    <>
      {WEBSITE_CATEGORY_KEYS.map((key) => {
        const own = findings.filter((f) => f.category === key);
        return (
          <Card key={key} id={`cat-${key}`} className="scroll-mt-24 break-inside-avoid-page">
            <CardHeader title={WEBSITE_CATEGORY_LABELS[key]} description={WEBSITE_CATEGORY_DESCRIPTIONS[key]} />
            <CardBody>
              {own.length ? (
                <ul className="divide-y divide-line">
                  {own.map((f) => (
                    <FindingCard key={f.id} finding={f} controls={controls?.(f)} />
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">No problems found in this category.</p>
              )}
            </CardBody>
          </Card>
        );
      })}
    </>
  );
}

const STATUS_STYLE: Record<CheckStatus, { label: string; tone: BadgeTone; Icon: typeof CheckCircle2 }> = {
  pass: { label: "Pass", tone: "green", Icon: CheckCircle2 },
  warning: { label: "Warning", tone: "amber", Icon: MinusCircle },
  fail: { label: "Fail", tone: "red", Icon: XCircle },
  unavailable: { label: "Not checked", tone: "neutral", Icon: CircleDashed },
};

export function ChecksTable({ checks }: { checks: CheckResult[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wider text-muted">
          <tr>
            <th scope="col" className="py-2 pr-4 font-semibold">Check</th>
            <th scope="col" className="py-2 pr-4 font-semibold">Category</th>
            <th scope="col" className="py-2 pr-4 font-semibold">Result</th>
            <th scope="col" className="py-2 font-semibold">What was measured</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {checks.map((c) => {
            const s = STATUS_STYLE[c.status];
            return (
              <tr key={c.id} className="align-top">
                <td className="py-2.5 pr-4 font-medium text-navy-900">{c.title}</td>
                <td className="whitespace-nowrap py-2.5 pr-4 text-muted">{WEBSITE_CATEGORY_LABELS[c.category]}</td>
                <td className="whitespace-nowrap py-2.5 pr-4">
                  <Badge tone={s.tone}>{s.label}</Badge>
                </td>
                <td className="py-2.5 text-muted">{c.evidence}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function CrawlSummary({ report }: { report: WebsiteAuditReport }) {
  const c = report.crawl;
  const stats: [string, number | string][] = [
    ["Pages read", c.pages.filter((p) => p.status !== null && p.status < 400).length],
    ["Links checked", c.links_checked],
    ["Products found", c.products_found],
    ["Images measured", c.images_inspected],
    ["Sitemap addresses", c.sitemap_urls],
    ["robots.txt", c.robots_txt === "found" ? "Found" : c.robots_txt === "not_found" ? "None" : "Unreadable"],
  ];
  return (
    <div className="space-y-5 text-sm">
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-canvas px-3 py-2.5">
            <dt className="text-xs text-muted">{label}</dt>
            <dd className="mt-0.5 font-display text-lg font-bold text-navy-900">{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <p className="mb-2 font-semibold text-navy-900">Pages</p>
        <ul className="space-y-1 text-muted">
          {c.pages.map((p) => (
            <li key={p.url} className="break-all">
              <Badge tone="neutral" className="mr-1.5">
                {p.type}
              </Badge>
              {p.url}{" "}
              <span className="text-xs">
                ({!p.robots_allowed ? "skipped: robots.txt" : p.status ? `HTTP ${p.status}` : "could not open"}
                {p.response_ms ? `, ${(p.response_ms / 1000).toFixed(1)} s` : ""})
              </span>
            </li>
          ))}
        </ul>
      </div>
      {c.notes.length || report.limitations.length ? (
        <div>
          <p className="mb-2 font-semibold text-navy-900">Limitations</p>
          <ul className="list-disc space-y-1 pl-5 text-muted">
            {[...c.notes, ...report.limitations].map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="text-xs text-muted">{report.scoring_method}</p>
    </div>
  );
}
