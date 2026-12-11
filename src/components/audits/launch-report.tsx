import { CalendarClock, OctagonAlert, Store } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatNumber } from "@/lib/domain/format";
import {
  LAUNCH_AREA_DESCRIPTIONS,
  LAUNCH_AREA_KEYS,
  LAUNCH_AREA_LABELS,
  LAUNCH_MARKETPLACE_LABELS,
  LAUNCH_QUESTION_KEYS,
  LAUNCH_QUESTIONS,
  launchAnswerLabel,
  type LaunchReport,
} from "@/lib/validation/launch-readiness";
import { AreaScores, AreaSection, FindingItem, TopActions } from "./report";

const FIT_TONE: Record<"high" | "medium" | "low", BadgeTone> = { high: "green", medium: "amber", low: "neutral" };

export function LaunchReportView({ report }: { report: LaunchReport }) {
  const channels = [...report.channel_plan].sort((a, b) => a.recommended_order - b.recommended_order);
  return (
    <div className="space-y-6">
      {report.blockers.length ? (
        <Card className="break-inside-avoid-page border-red-200">
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2 text-red-700">
                <OctagonAlert className="size-4" aria-hidden /> Blockers to fix before listing
              </span>
            }
          />
          <CardBody>
            <ul className="divide-y divide-line">
              {report.blockers.map((f, i) => (
                <FindingItem key={i} finding={f} />
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-5 print:block print:space-y-6">
        <Card className="break-inside-avoid-page lg:col-span-3">
          <CardHeader
            title="Summary"
            action={
              report.ready_in_weeks !== null ? (
                <Badge tone="navy">
                  <CalendarClock className="size-3" aria-hidden /> Ready in about {report.ready_in_weeks} {report.ready_in_weeks === 1 ? "week" : "weeks"}
                </Badge>
              ) : null
            }
          />
          <CardBody>
            <p className="text-sm leading-relaxed text-navy-800">{report.summary}</p>
            <div className="mt-6">
              <AreaScores areas={report.areas} keys={LAUNCH_AREA_KEYS} labels={LAUNCH_AREA_LABELS} />
            </div>
          </CardBody>
        </Card>
        <Card className="break-inside-avoid-page lg:col-span-2">
          <CardHeader title="Top actions" description="Highest-value steps first" />
          <CardBody>
            <TopActions actions={report.top_actions} labels={LAUNCH_AREA_LABELS} />
          </CardBody>
        </Card>
      </div>

      <Card className="break-inside-avoid-page">
        <CardHeader title="Where to launch" description="Recommended marketplaces, in launch order" />
        <CardBody>
          {channels.length ? (
            <ol className="grid gap-4 md:grid-cols-2">
              {channels.map((c) => (
                <li key={c.marketplace} className="break-inside-avoid rounded-2xl border border-line p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-2 font-semibold text-navy-900">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-navy-900 text-xs font-bold text-brand-400">{c.recommended_order}</span>
                      <Store className="size-4 text-muted" aria-hidden />
                      {LAUNCH_MARKETPLACE_LABELS[c.marketplace]}
                    </p>
                    <Badge tone={FIT_TONE[c.fit]}>Fit: {c.fit}</Badge>
                  </div>
                  <p className="mt-2 text-sm text-navy-800">{c.reason}</p>
                  {c.requirements.length ? (
                    <>
                      <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Still needed</p>
                      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-navy-800">
                        {c.requirements.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-muted">No marketplace recommendation was made.</p>
          )}
        </CardBody>
      </Card>

      <Card className="break-inside-avoid-page">
        <CardHeader title="Launch plan" description="From today to the first orders" />
        <CardBody>
          <ol className="relative space-y-6 border-l-2 border-brand-100 pl-6">
            {report.launch_plan.map((p, i) => (
              <li key={i} className="relative break-inside-avoid">
                <span className="absolute -left-[33px] top-0.5 size-4 rounded-full border-4 border-white bg-brand-500" aria-hidden />
                <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">{p.phase}</p>
                <p className="font-semibold text-navy-900">{p.title}</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-navy-800">
                  {p.steps.map((s, j) => (
                    <li key={j}>{s}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </CardBody>
      </Card>

      {LAUNCH_AREA_KEYS.map((key) => (
        <AreaSection key={key} id={`area-${key}`} title={LAUNCH_AREA_LABELS[key]} description={LAUNCH_AREA_DESCRIPTIONS[key]} area={report.areas[key]} />
      ))}

      <Card className="break-inside-avoid-page">
        <CardHeader title="What the audit looked at" description="Checklist answers and measured facts" />
        <CardBody className="space-y-5 text-sm">
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {[
              ["SKUs reviewed", formatNumber(report.evidence.catalogue_skus)],
              ["Ready to list", report.evidence.product_analysis ? formatNumber(report.evidence.product_analysis.ready_to_list) : "–"],
              ["Average readiness", report.evidence.product_analysis ? `${Math.round(report.evidence.product_analysis.average_readiness)}/100` : "–"],
              ["SKUs with costs", formatNumber(report.evidence.skus_with_costs)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-xl bg-canvas px-3 py-2.5">
                <dt className="text-xs text-muted">{label}</dt>
                <dd className="mt-0.5 font-display text-lg font-bold text-navy-900">{value}</dd>
              </div>
            ))}
          </dl>
          <div>
            <p className="mb-2 font-semibold text-navy-900">Checklist</p>
            <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
              {LAUNCH_QUESTION_KEYS.map((k) => (
                <div key={k} className="flex justify-between gap-3 border-b border-line/60 py-1">
                  <dt className="text-muted">{LAUNCH_QUESTIONS[k].label}</dt>
                  <dd className="text-right font-medium text-navy-900">{launchAnswerLabel(k, report.inputs[k])}</dd>
                </div>
              ))}
            </dl>
            {report.inputs.target_marketplaces.length ? (
              <p className="mt-2 text-muted">
                Brand&apos;s targets: <span className="text-navy-900">{report.inputs.target_marketplaces.map((m) => LAUNCH_MARKETPLACE_LABELS[m]).join(", ")}</span>
              </p>
            ) : null}
            {report.evidence.product_analysis ? (
              <p className="mt-1 text-muted">Product data from the analysis of {report.evidence.product_analysis.file}.</p>
            ) : (
              <p className="mt-1 text-muted">No Product Intelligence analysis yet, so only catalogue basics were checked.</p>
            )}
          </div>
          {report.limitations.length ? (
            <div>
              <p className="mb-2 font-semibold text-navy-900">Limitations</p>
              <ul className="list-disc space-y-1 pl-5 text-muted">
                {report.limitations.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
            Generated by the ElevanX launch readiness audit (beta) with <Badge tone="neutral">{report.models.analysis}</Badge>. Margins use the fee settings in Pricing
            Intelligence. AI findings can be wrong; check them before sharing with a client.
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
