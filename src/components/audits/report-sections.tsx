import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { cn } from "@/lib/cn";
import { scoreBand } from "@/lib/validation/audit-report";
import type { WebsiteAuditReport } from "@/lib/validation/website-audit";
import type { AuditFindingRow } from "@/lib/services/audits";
import {
  buildReportSections,
  PRIORITY_LABELS,
  REPORT_SECTION_DESCRIPTIONS,
  REPORT_SECTION_LABELS,
  type Priority,
} from "@/lib/domain/website-audit-sections";
import { BAND, SEVERITY_LABEL, SEVERITY_TONE } from "./report";
import { findingId } from "./website-report";

// The client-facing sections of the Website Audit report: coverage, the six
// plan sections, issues by priority, the 90-day roadmap and the matching
// ElevanX services. Server components, shared by the agency page and the
// client portal; everything is worked out in code from the stored report.

const PRIORITY_TONE: Record<Priority, "red" | "amber" | "neutral"> = { high: "red", medium: "amber", low: "neutral" };

export function WebsiteReportSections({ report, findings }: { report: WebsiteAuditReport; findings: AuditFindingRow[] }) {
  const s = buildReportSections(report, findings);
  const c = s.coverage;
  return (
    <>
      <Card className="break-inside-avoid-page">
        <CardHeader title="Health by area" description="Six areas of the ElevanX brand health report. Scored by code from the checks that could run; areas without evidence are marked Not assessed." />
        <CardBody className="space-y-5">
          <p className="rounded-xl bg-canvas px-4 py-3 text-sm text-navy-800">
            <span className="font-semibold text-navy-900">Assessment coverage: {c.percent}%.</span> {c.checksRan} of {c.checksTotal} checks could run, on {c.pagesRead} page
            {c.pagesRead === 1 ? "" : "s"} read, {c.productsFound} product{c.productsFound === 1 ? "" : "s"} found and {c.imagesMeasured} image{c.imagesMeasured === 1 ? "" : "s"} measured.{" "}
            {c.sectionsAssessed} of 6 areas assessed{c.notAssessed.length ? ` (not assessed: ${c.notAssessed.join(", ").toLowerCase()})` : ""}.
          </p>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {s.sections.map((sec) => {
              const band = BAND[scoreBand(sec.score)];
              return (
                <li key={sec.key} className="break-inside-avoid rounded-2xl border border-line bg-white p-4">
                  <p className="text-sm font-semibold text-navy-900">{REPORT_SECTION_LABELS[sec.key]}</p>
                  <p className="mt-0.5 text-xs text-muted">{REPORT_SECTION_DESCRIPTIONS[sec.key]}</p>
                  <p className="mt-2 flex items-baseline gap-2">
                    <span className="font-display text-3xl font-extrabold text-navy-900">{sec.score ?? "–"}</span>
                    <span className={cn("inline-flex items-center gap-1 text-xs font-medium", band.text)}>
                      <band.Icon className="size-3.5" aria-hidden /> {band.label}
                    </span>
                  </p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                    <div className={cn("h-full rounded-full", band.bar)} style={{ width: `${sec.score ?? 0}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-muted">
                    {sec.issues.high} high · {sec.issues.medium} medium · {sec.issues.low} low priority issues
                  </p>
                  <p className="mt-1 text-xs text-muted">{sec.note}</p>
                </li>
              );
            })}
          </ul>
        </CardBody>
      </Card>

      <Card className="break-inside-avoid-page">
        <CardHeader title="Issues by priority" description="High covers critical and high severity. Full evidence for each issue is in the findings below." />
        <CardBody className="space-y-5">
          {(["high", "medium", "low"] as const).map((p) => (
            <div key={p}>
              <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy-900">
                <Badge tone={PRIORITY_TONE[p]}>{PRIORITY_LABELS[p]}</Badge> {s.priorities[p].length} issue{s.priorities[p].length === 1 ? "" : "s"}
              </p>
              {s.priorities[p].length ? (
                <ul className="space-y-1.5 text-sm">
                  {s.priorities[p].map((f) => (
                    <li key={f.id} className="flex flex-wrap items-baseline gap-2">
                      <span className="font-mono text-xs text-muted">{findingId(f)}</span>
                      <Badge tone={SEVERITY_TONE[f.severity]}>{SEVERITY_LABEL[f.severity]}</Badge>
                      <span className="text-navy-800">{f.title}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">None.</p>
              )}
            </div>
          ))}
        </CardBody>
      </Card>

      <Card className="break-inside-avoid-page">
        <CardHeader title="Improvement roadmap" description="Ordered by priority. Timings are a suggested plan, not a promise of results." />
        <CardBody>
          <ol className="grid gap-4 lg:grid-cols-3">
            {s.roadmap.map((phase) => (
              <li key={phase.key} className="rounded-2xl border border-line bg-white p-4">
                <p className="text-sm font-semibold text-navy-900">{phase.label}</p>
                <p className="text-xs text-muted">{phase.window}</p>
                {phase.items.length ? (
                  <ul className="mt-3 space-y-2 text-sm">
                    {phase.items.map((it, i) => (
                      <li key={i}>
                        <p className="font-medium text-navy-900">{it.title}</p>
                        <p className="text-navy-800">{it.action}</p>
                      </li>
                    ))}
                    {phase.more ? <li className="text-xs text-muted">and {phase.more} more in the findings below</li> : null}
                  </ul>
                ) : (
                  <p className="mt-3 text-sm text-muted">Nothing in this phase.</p>
                )}
              </li>
            ))}
          </ol>
        </CardBody>
      </Card>

      {s.services.length ? (
        <Card className="break-inside-avoid-page">
          <CardHeader title="Recommended ElevanX services" description="Matched to the problems this audit found." />
          <CardBody>
            <ul className="divide-y divide-line text-sm">
              {s.services.map((svc) => (
                <li key={svc.service} className="py-3 first:pt-0 last:pb-0">
                  <p className="font-semibold text-navy-900">{svc.service}</p>
                  <p className="text-navy-800">{svc.why}</p>
                  <p className="text-xs text-muted">Delivered with: {svc.agents}</p>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
