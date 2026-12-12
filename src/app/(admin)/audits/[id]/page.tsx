import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Logo } from "@/components/ui/logo";
import { AuditStatusBadge } from "@/components/status-badges";
import { AutoRefresh } from "@/components/audits/auto-refresh";
import { PrintReportButton } from "@/components/audits/print-button";
import { RunAuditButton } from "@/components/audits/run-audit-button";
import { AreaScores, AreaSection, OverallScore, SalesLeakage, TopActions } from "@/components/audits/report";
import { LaunchReportView } from "@/components/audits/launch-report";
import { launchReportSchema } from "@/lib/validation/launch-readiness";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getAuditJob, listAuditFindings } from "@/lib/services/audits";
import { websiteAuditReportSchema } from "@/lib/validation/website-audit";
import { AuditProgress, CategoryScores, ChecksTable, CrawlSummary, FindingsByCategory } from "@/components/audits/website-report";
import { FindingControls, ReviewPanel } from "@/components/audits/review-controls";
import { MarketplaceLeakageView } from "@/components/audits/marketplace-leakage";
import { WebsiteReportSections } from "@/components/audits/report-sections";
import { isAuditEngineConfigured } from "@/lib/audit-engine/config";
import { canRunAudit, isStalledRun } from "@/lib/domain/audits";
import { formatDateTime, formatNumber, hostnameOf } from "@/lib/domain/format";
import { uuidSchema } from "@/lib/validation/shared";
import { AUDIT_AREA_DESCRIPTIONS, AUDIT_AREA_KEYS, AUDIT_AREA_LABELS, AUDIT_TYPE_LABELS, auditReportSchema } from "@/lib/validation/audit-report";

export const metadata: Metadata = { title: "Brand health report" };
// The audit runs after the Run button's response, within this limit.
export const maxDuration = 300;

export default async function AuditReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const job = await getAuditJob(supabase, ws, id);
  if (!job) notFound();

  const isLaunch = job.audit_type === "launch";
  const isV2 = !isLaunch && !!job.report && (job.report as { version?: unknown }).version === 2;
  const parsedV2 = isV2 ? websiteAuditReportSchema.safeParse(job.report) : null;
  const webReport = parsedV2?.success ? parsedV2.data : null;
  const findings = webReport ? await listAuditFindings(supabase, job.id) : [];
  const parsed = job.report && !isLaunch && !isV2 ? auditReportSchema.safeParse(job.report) : null;
  const report = parsed?.success ? parsed.data : null;
  const parsedLaunch = job.report && isLaunch ? launchReportSchema.safeParse(job.report) : null;
  const launchReport = parsedLaunch?.success ? parsedLaunch.data : null;
  const hasReport = !!(report || launchReport || webReport);
  const stalled = isStalledRun(job);
  const running = job.status === "running" && !stalled;
  const runnable = ws.canWrite && isAuditEngineConfigured() && canRunAudit(job);
  const brandName = job.brands?.name ?? "Brand";

  return (
    <>
      <AutoRefresh active={running} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href="/audits" className="inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
          <ArrowLeft className="size-4" aria-hidden /> Audits
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          {runnable ? <RunAuditButton jobId={job.id} retry={job.status !== "queued"} size="md" /> : null}
          {hasReport ? <PrintReportButton /> : null}
        </div>
      </div>

      <header className="mb-8 rounded-3xl border border-line/80 bg-surface p-6 shadow-card sm:p-8 print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <div className="hidden print:mb-6 print:block">
          <Logo />
        </div>
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0">
            <p className="eyebrow mb-2 text-brand-600">{isLaunch ? "Launch readiness report" : webReport ? "Website audit report" : "Brand health report"}</p>
            <h1 className="font-display text-3xl font-extrabold tracking-tight text-navy-900">{brandName}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
              {job.website_url ? (
                <>
                  <a href={job.website_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 hover:text-brand-600">
                    {hostnameOf(job.website_url)} <ExternalLink className="size-3.5 print:hidden" aria-hidden />
                  </a>
                  <span>·</span>
                </>
              ) : null}
              <span>{AUDIT_TYPE_LABELS[job.audit_type]} audit</span>
              <span>·</span>
              <span>{formatDateTime(job.completed_at ?? job.created_at)}</span>
              <span className="print:hidden">
                <AuditStatusBadge status={job.status} />
              </span>
            </p>
          </div>
          {hasReport ? <OverallScore score={job.overall_score} /> : null}
        </div>
      </header>

      {running ? (
        <Alert tone="info" className="mb-8">
          <span className="inline-flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            <strong className="font-semibold">The audit is running.</strong>{" "}
            {isLaunch ? "It reviews the checklist, product data and margins and writes the launch plan." : "It reads the website, runs the rule checks, and the AI explains what was found."} This
            usually takes one to three minutes. You can close this page; the audit keeps running and the page updates by itself.
          </span>
          {!isLaunch ? (
            <div className="mt-4">
              <AuditProgress stage={job.stage} progress={job.progress} />
            </div>
          ) : null}
        </Alert>
      ) : null}
      {stalled ? (
        <Alert tone="error" className="mb-8">
          This audit stopped before it finished. {runnable ? "Use Retry to run it again." : null}
        </Alert>
      ) : null}
      {job.status === "failed" && job.error_message ? (
        <Alert tone="error" className="mb-8">
          <strong className="font-semibold">The audit failed.</strong> {job.error_message}
        </Alert>
      ) : null}
      {job.status === "queued" ? (
        <Alert tone="info" className="mb-8">
          This audit is queued.{" "}
          {isAuditEngineConfigured() ? "Use Run to start it." : "It will run once the AI key (ANTHROPIC_API_KEY) is added to the server settings."}
        </Alert>
      ) : null}
      {job.status === "completed" && !hasReport ? (
        <Alert tone="error" className="mb-8">
          The stored report could not be read. Run a new audit for this brand.
        </Alert>
      ) : null}

      {job.status === "completed" && hasReport ? (
        <Card className="mb-8 print:hidden">
          <CardHeader
            title={job.review_status === "approved" ? "Approved: the client can see this report" : job.review_status === "rejected" ? "Rejected: the client will not see this report" : "Waiting for your review"}
            description={
              job.review_status === "pending"
                ? "The client can't see this report yet. Check the findings below, edit or hide any that are wrong, then approve it for the client portal."
                : `${job.reviewed_at ? `Reviewed ${formatDateTime(job.reviewed_at)}.` : ""}${job.review_note ? ` Note: ${job.review_note}` : ""}`
            }
            action={<Badge tone={job.review_status === "approved" ? "green" : job.review_status === "rejected" ? "red" : "amber"}>{job.review_status === "approved" ? "Approved" : job.review_status === "rejected" ? "Rejected" : "In review"}</Badge>}
          />
          {ws.canWrite ? (
            <CardBody>
              <ReviewPanel jobId={job.id} status={job.review_status} />
            </CardBody>
          ) : null}
        </Card>
      ) : null}

      {webReport ? (
        <div className="space-y-6">
          {webReport.ai_status === "failed" ? (
            <Alert tone="info">
              The AI explanation step did not finish ({webReport.ai_error ?? "unknown error"}). The scores and rule findings are complete; their wording is standard. Use Retry to run the audit
              again if you want the AI explanations.
            </Alert>
          ) : null}
          <div className="grid gap-6 lg:grid-cols-5 print:block print:space-y-6">
            <Card className="lg:col-span-3 break-inside-avoid-page">
              <CardHeader title="Executive summary" />
              <CardBody>
                <p className="text-sm leading-relaxed text-navy-800">{webReport.summary}</p>
              </CardBody>
            </Card>
            <Card className="lg:col-span-2 break-inside-avoid-page">
              <CardHeader title="Top actions" description="Highest-value fixes first" />
              <CardBody>
                {webReport.top_actions.length ? (
                  <ol className="list-decimal space-y-3 pl-5 text-sm">
                    {webReport.top_actions.map((a, i) => (
                      <li key={i}>
                        <p className="font-semibold text-navy-900">{a.title}</p>
                        <p className="text-navy-800">{a.detail}</p>
                        <p className="text-xs text-muted">
                          Impact {a.impact} · effort {a.effort}
                        </p>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="text-sm text-muted">See the findings below.</p>
                )}
              </CardBody>
            </Card>
          </div>
          <Card className="break-inside-avoid-page">
            <CardHeader title="Technical score by category" description="The six weighted categories behind the overall score. Calculated by code from the rule checks, not by the AI" />
            <CardBody>
              <CategoryScores categories={webReport.categories} />
            </CardBody>
          </Card>
          <WebsiteReportSections report={webReport} findings={findings} />
          <FindingsByCategory findings={findings} controls={ws.canWrite && job.review_status !== "approved" ? (f) => <FindingControls finding={f} /> : undefined} />
          {webReport.marketplace ? (
            <Card className="break-inside-avoid-page">
              <CardHeader title="Sales leakage on marketplaces" description="From the brand's uploaded Amazon and Flipkart reports" />
              <CardBody>
                <MarketplaceLeakageView leakage={webReport.marketplace} />
              </CardBody>
            </Card>
          ) : null}
          <Card className="break-inside-avoid-page">
            <CardHeader title="All rule checks" description="Pass, warning, fail, or not checked when the data wasn't available (never counted as a fail)" />
            <CardBody>
              <ChecksTable checks={webReport.checks} />
            </CardBody>
          </Card>
          <Card className="break-inside-avoid-page">
            <CardHeader title="What the audit looked at" description="Measured by ElevanX, not estimated" />
            <CardBody>
              <CrawlSummary report={webReport} />
              <p className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted">
                Generated by the ElevanX Website Audit agent (beta){webReport.model ? <> with <Badge tone="neutral">{webReport.model}</Badge></> : null}. AI explanations can be wrong; review them before approving.
              </p>
            </CardBody>
          </Card>
        </div>
      ) : null}

      {report ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-5 print:block print:space-y-6">
            <Card className="lg:col-span-3 break-inside-avoid-page">
              <CardHeader title="Summary" />
              <CardBody>
                <p className="text-sm leading-relaxed text-navy-800">{report.summary}</p>
                <div className="mt-6">
                  <AreaScores areas={report.areas} />
                </div>
              </CardBody>
            </Card>
            <Card className="lg:col-span-2 break-inside-avoid-page">
              <CardHeader title="Top actions" description="Highest-value fixes first" />
              <CardBody>
                <TopActions actions={report.top_actions} />
              </CardBody>
            </Card>
          </div>

          {AUDIT_AREA_KEYS.map((key) => (
            <AreaSection key={key} id={`area-${key}`} title={AUDIT_AREA_LABELS[key]} description={AUDIT_AREA_DESCRIPTIONS[key]} area={report.areas[key]} />
          ))}

          <SalesLeakage report={report} uploadHref={`/audits/marketplace/${job.brand_id}`} />

          <Card className="break-inside-avoid-page">
            <CardHeader title="What the audit looked at" description="Measured by ElevanX, not estimated" />
            <CardBody className="space-y-5 text-sm">
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  ["Pages read", report.evidence.pages.length],
                  ["Products found on site", report.evidence.website_products_found],
                  ["Images reviewed", report.evidence.images_reviewed],
                  ["Catalogue SKUs", report.evidence.catalogue_products],
                  ["SKUs matched on site", report.evidence.matched_products],
                  ["Price mismatches", report.evidence.price_mismatches],
                ].map(([label, value]) => (
                  <div key={label as string} className="rounded-xl bg-canvas px-3 py-2.5">
                    <dt className="text-xs text-muted">{label}</dt>
                    <dd className="mt-0.5 font-display text-lg font-bold text-navy-900">{formatNumber(value as number)}</dd>
                  </div>
                ))}
              </dl>
              <div>
                <p className="mb-2 font-semibold text-navy-900">Pages</p>
                <ul className="space-y-1 text-muted">
                  {report.evidence.pages.map((p) => (
                    <li key={p.url} className="break-all">
                      {p.title ? <span className="text-navy-800">{p.title}</span> : null} {p.url} <span className="text-xs">(HTTP {p.status})</span>
                    </li>
                  ))}
                </ul>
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
                Generated by the ElevanX Brand Health Audit agent (beta) with
                <Badge tone="neutral">{report.models.analysis}</Badge>
                and
                <Badge tone="neutral">{report.models.extraction}</Badge>. AI findings can be wrong; check them before sharing with a client.
              </p>
            </CardBody>
          </Card>
        </div>
      ) : null}
      {launchReport ? <LaunchReportView report={launchReport} /> : null}
    </>
  );
}
