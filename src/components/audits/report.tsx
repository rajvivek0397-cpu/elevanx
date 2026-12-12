import { AlertTriangle, CheckCircle2, CircleDashed, Info, TrendingDown } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { MarketplaceLeakageView } from "./marketplace-leakage";
import {
  AUDIT_AREA_KEYS,
  AUDIT_AREA_LABELS,
  scoreBand,
  type AuditArea,
  type AuditFinding,
  type AuditReport,
  type Severity,
} from "@/lib/validation/audit-report";

export const BAND = {
  good: { label: "Healthy", bar: "bg-emerald-500", text: "text-emerald-700", tone: "green" as BadgeTone, Icon: CheckCircle2 },
  fair: { label: "Needs work", bar: "bg-amber-500", text: "text-amber-800", tone: "amber" as BadgeTone, Icon: Info },
  poor: { label: "At risk", bar: "bg-red-500", text: "text-red-700", tone: "red" as BadgeTone, Icon: AlertTriangle },
  none: { label: "Not assessed", bar: "bg-slate-300", text: "text-muted", tone: "neutral" as BadgeTone, Icon: CircleDashed },
};

export const SEVERITY_TONE: Record<Severity, BadgeTone> = { critical: "red", high: "orange", medium: "amber", low: "neutral" };
export const SEVERITY_LABEL: Record<Severity, string> = { critical: "Critical", high: "High", medium: "Medium", low: "Low" };

export function ScoreBadge({ score }: { score: number | null }) {
  const band = BAND[scoreBand(score)];
  return <Badge tone={band.tone}>{score === null ? "No score" : `${score}/100`}</Badge>;
}

/** Overall score as a hero number with a status label (never colour alone). */
export function OverallScore({ score }: { score: number | null }) {
  const band = BAND[scoreBand(score)];
  return (
    <div className="flex items-end gap-4">
      <p className="font-display text-6xl font-extrabold leading-none tracking-tight text-navy-900">
        {score ?? "–"}
        <span className="text-2xl font-bold text-muted">/100</span>
      </p>
      <span className={cn("mb-1 inline-flex items-center gap-1.5 text-sm font-semibold", band.text)}>
        <band.Icon className="size-4" aria-hidden /> {band.label}
      </span>
    </div>
  );
}

/** Horizontal meter per area: one bar, value label in text ink, status icon + word. */
export function AreaScores<K extends string>({
  areas,
  keys = AUDIT_AREA_KEYS as unknown as readonly K[],
  labels = AUDIT_AREA_LABELS as unknown as Record<K, string>,
}: {
  areas: Record<K, AuditArea>;
  keys?: readonly K[];
  labels?: Record<K, string>;
}) {
  return (
    <ul className="space-y-4">
      {keys.map((key) => {
        const area = areas[key];
        const score = area.assessed ? area.score : null;
        const band = BAND[scoreBand(score)];
        return (
          <li key={key}>
            <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
              <a href={`#area-${key}`} className="font-semibold text-navy-900 hover:text-brand-600">
                {labels[key]}
              </a>
              <span className="flex items-center gap-2 tabular-nums">
                <span className={cn("inline-flex items-center gap-1 text-xs font-medium", band.text)}>
                  <band.Icon className="size-3.5" aria-hidden />
                  {band.label}
                </span>
                <span className="font-semibold text-navy-900">{score === null ? "–" : `${score}/100`}</span>
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-slate-100"
              role="meter"
              aria-label={`${labels[key]} score`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={score ?? undefined}
              aria-valuetext={score === null ? "Not assessed" : `${score} out of 100, ${band.label}`}
            >
              <div className={cn("h-full rounded-full", band.bar)} style={{ width: `${score ?? 0}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function FindingItem({ finding }: { finding: AuditFinding }) {
  return (
    <li className="break-inside-avoid py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={SEVERITY_TONE[finding.severity]}>{SEVERITY_LABEL[finding.severity]}</Badge>
        <p className="font-semibold text-navy-900">{finding.title}</p>
      </div>
      <p className="mt-1.5 text-sm text-navy-800">{finding.detail}</p>
      <p className="mt-1.5 text-xs text-muted">
        <span className="font-semibold text-navy-700">Evidence:</span> {finding.evidence}
      </p>
      <p className="mt-1.5 text-sm text-navy-800">
        <span className="font-semibold text-brand-700">Fix:</span> {finding.recommendation}
      </p>
    </li>
  );
}

export function AreaSection({ id, title, description, area }: { id: string; title: string; description: string; area: AuditArea }) {
  const score = area.assessed ? area.score : null;
  return (
    <Card id={id} className="scroll-mt-24 break-inside-avoid-page">
      <CardHeader title={title} description={description} action={<ScoreBadge score={score} />} />
      <CardBody>
        <p className="text-sm text-navy-800">{area.summary}</p>
        {area.findings.length ? (
          <ul className="mt-4 divide-y divide-line border-t border-line pt-4">
            {area.findings.map((f, i) => (
              <FindingItem key={i} finding={f} />
            ))}
          </ul>
        ) : null}
      </CardBody>
    </Card>
  );
}

export function SalesLeakage({ report, uploadHref }: { report: AuditReport; uploadHref?: string }) {
  const mp = report.marketplace;
  return (
    <Card className="break-inside-avoid-page">
      <CardHeader
        title="Potential sales leakage"
        description={mp ? "Where the brand is losing sales on Amazon, Flipkart and its website" : "Where the site is likely losing sales"}
        action={
          mp ? (
            <Badge tone="red">
              <TrendingDown className="size-3" aria-hidden /> ₹{Math.round(mp.monthly_loss).toLocaleString("en-IN")} a month
            </Badge>
          ) : (
            <Badge tone="neutral">
              <TrendingDown className="size-3" aria-hidden /> To be estimated
            </Badge>
          )
        }
      />
      <CardBody>
        {mp ? (
          <div className="mb-6">
            <p className="mb-4 rounded-xl bg-canvas px-4 py-3 text-sm text-navy-800">
              Worked out by ElevanX from the brand&apos;s own Amazon and Flipkart reports: each problem listing is valued at its daily sales in the uploaded sales report,
              times 30. Figures marked as estimates had no sales of their own in that period.
            </p>
            <MarketplaceLeakageView leakage={mp} />
          </div>
        ) : (
          <p className="rounded-xl bg-canvas px-4 py-3 text-sm text-navy-800">
            Lost sales are not estimated from a website alone. Upload the brand&apos;s Amazon and Flipkart listings and sales reports
            {uploadHref ? (
              <>
                {" "}
                in{" "}
                <a href={uploadHref} className="font-semibold text-brand-600 hover:text-brand-700 print:text-navy-800">
                  Marketplace reports
                </a>
              </>
            ) : null}{" "}
            and run the audit again to put a rupee figure on it. The signals below are what the audit could see on the site.
          </p>
        )}
        {mp && report.sales_leakage_signals.length ? <p className="mt-2 font-semibold text-navy-900">What the audit found</p> : null}
        {report.sales_leakage_signals.length ? (
          <ul className="mt-4 divide-y divide-line">
            {report.sales_leakage_signals.map((f, i) => (
              <FindingItem key={i} finding={f} />
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-muted">No leakage signals were found on the pages reviewed.</p>
        )}
      </CardBody>
    </Card>
  );
}

const LEVEL_TONE: Record<"high" | "medium" | "low", BadgeTone> = { high: "orange", medium: "blue", low: "neutral" };

type Action<K extends string> = { title: string; detail: string; area: K; impact: "high" | "medium" | "low"; effort: "high" | "medium" | "low" };

export function TopActions<K extends string>({
  actions,
  labels = AUDIT_AREA_LABELS as unknown as Record<K, string>,
}: {
  actions: Action<K>[];
  labels?: Record<K, string>;
}) {
  if (!actions.length) return <p className="text-sm text-muted">No actions were suggested.</p>;
  return (
    <ol className="space-y-4">
      {actions.map((a, i) => (
        <li key={i} className="flex gap-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-xs font-bold text-brand-400">{i + 1}</span>
          <div className="min-w-0">
            <p className="font-semibold text-navy-900">{a.title}</p>
            <p className="mt-0.5 text-sm text-navy-800">{a.detail}</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Badge tone="navy">{labels[a.area]}</Badge>
              <Badge tone={LEVEL_TONE[a.impact]}>Impact: {a.impact}</Badge>
              <Badge tone="neutral">Effort: {a.effort}</Badge>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

