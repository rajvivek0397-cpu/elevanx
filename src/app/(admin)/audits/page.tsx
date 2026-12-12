import type { Metadata } from "next";
import Link from "next/link";
import { Building2, FileText, Globe, IndianRupee, ListChecks, ScanSearch, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { AuditStatusBadge } from "@/components/status-badges";
import { AuditRequestForm } from "@/components/audits/audit-request-form";
import { CancelAuditButton } from "@/components/audits/cancel-audit-button";
import { RunAuditButton } from "@/components/audits/run-audit-button";
import { AutoRefresh } from "@/components/audits/auto-refresh";
import { ScoreBadge } from "@/components/audits/report";
import { Badge } from "@/components/ui/badge";
import { AUDIT_STAGE_LABELS } from "@/lib/validation/website-audit";
import { isAuditEngineConfigured } from "@/lib/audit-engine/config";
import { canRunAudit, isStalledRun } from "@/lib/domain/audits";
import { AUDIT_TYPE_LABELS } from "@/lib/validation/audit-report";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listBrandOptions } from "@/lib/services/brands";
import { countAuditJobsByStatus, listAuditJobs } from "@/lib/services/audits";
import { formatDateTime, formatNumber, hostnameOf } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Brand audits" };
// Audits run after the action's response, within this limit.
export const maxDuration = 300;

const STEPS = [
  { icon: Building2, title: "Pick a brand", text: "Choose a client brand. Its website is filled in from the brand profile." },
  { icon: Globe, title: "Confirm the website", text: "Adjust the URL for this audit if the storefront lives elsewhere." },
  { icon: ListChecks, title: "Choose the audit", text: "Basic reads the website, Advanced adds catalogue price checks, Launch readiness is for brands not online yet." },
  { icon: Sparkles, title: "Read the report", text: "Scores for five areas, the top fixes and a PDF you can share, in one to three minutes." },
];

export default async function AuditsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const [brands, jobs, counts] = await Promise.all([listBrandOptions(supabase, ws), listAuditJobs(supabase, ws), countAuditJobsByStatus(supabase, ws)]);
  const engineReady = isAuditEngineConfigured();
  const anyRunning = jobs.some((j) => j.status === "running" && !isStalledRun(j));

  return (
    <>
      <AutoRefresh active={anyRunning} />
      <PageHeader eyebrow="Brand health" title="Brand audit workspace" description="Run the Brand Health Audit agent on any client's website and read the scored report.">
        <HeroStats
          items={[
            { label: "Audit jobs", value: formatNumber(counts.total) },
            { label: "Queued", value: formatNumber(counts.queued) },
            { label: "Running", value: formatNumber(counts.running) },
            { label: "Completed", value: formatNumber(counts.completed) },
          ]}
        />
      </PageHeader>

      <ol className="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <li key={title} className="relative rounded-2xl border border-line/80 bg-surface p-5 shadow-card">
            <div className="flex items-center justify-between">
              <span className="flex size-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="font-display text-sm font-extrabold text-navy-900/15">0{i + 1}</span>
            </div>
            <p className="mt-4 font-display text-sm font-bold text-navy-900">{title}</p>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </li>
        ))}
      </ol>

      {engineReady ? (
        <Alert tone="info" className="mb-8">
          <strong className="font-semibold">The Brand Health Audit agent is in beta.</strong> It reads the website with AI and scores what it can see. Check findings before you
          share a report with a client. To put a rupee figure on lost sales, upload the brand&apos;s Amazon and Flipkart reports first.
        </Alert>
      ) : (
        <Alert tone="info" className="mb-8">
          <strong className="font-semibold">The audit engine needs an AI key.</strong> Add <code className="rounded bg-white px-1">ANTHROPIC_API_KEY</code> to the server
          settings. Until then, audits you start are recorded as <em>Queued</em> and no findings are generated.
        </Alert>
      )}

      <Link
        href="/audits/marketplace"
        className="mb-8 flex flex-wrap items-center gap-4 rounded-2xl border border-line/80 bg-surface p-5 shadow-card transition-colors hover:border-brand-300"
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <IndianRupee className="size-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-display text-sm font-bold text-navy-900">Marketplace reports</span>
          <span className="block text-sm text-muted">
            Upload a brand&apos;s Amazon and Flipkart listings and sales reports. The audit then checks the real listings and shows lost sales in rupees.
          </span>
        </span>
        <span className="text-sm font-semibold text-brand-600">Choose a brand to upload for →</span>
      </Link>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1 lg:self-start">
          <CardHeader title="New audit" description="Run a brand health audit" />
          <CardBody>
            {!ws.canWrite ? (
              <p className="text-sm text-muted">Your role is read-only, so you can view audits but not start them.</p>
            ) : brands.length ? (
              <AuditRequestForm brands={brands} defaultBrandId={typeof sp.brand === "string" ? sp.brand : undefined} engineReady={engineReady} />
            ) : (
              <EmptyState icon={Building2} title="No brands yet" description="Add a brand before requesting an audit." action={<ButtonLink href="/brands/new">Add brand</ButtonLink>} />
            )}
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Audit jobs" description="Most recent first" action={<span className="rounded-full bg-canvas px-2.5 py-1 text-xs font-semibold text-navy-700">{formatNumber(counts.total)} total</span>} />
          {jobs.length ? (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-line bg-canvas/60 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th scope="col" className="px-6 py-3 font-semibold">Brand</th>
                    <th scope="col" className="px-6 py-3 font-semibold">Website</th>
                    <th scope="col" className="px-6 py-3 font-semibold">Requested</th>
                    <th scope="col" className="px-6 py-3 font-semibold">Status</th>
                    <th scope="col" className="px-6 py-3 font-semibold">Score</th>
                    <th scope="col" className="px-6 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {jobs.map((job) => (
                    <tr key={job.id} className="transition-colors hover:bg-canvas/60">
                      <td className="px-6 py-4">
                        <Link href={`/brands/${job.brand_id}`} className="group flex items-center gap-3 whitespace-nowrap font-semibold text-navy-900 hover:text-brand-600">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-xs font-bold text-brand-400" aria-hidden>
                            {job.brands?.name?.charAt(0).toUpperCase()}
                          </span>
                          {job.brands?.name}
                        </Link>
                      </td>
                      <td className="px-6 py-4 text-navy-800">
                        {job.website_url ? hostnameOf(job.website_url) : <span className="text-muted">No website</span>}
                        <Badge tone={job.audit_type === "launch" ? "orange" : "neutral"} className="ml-2">
                          {AUDIT_TYPE_LABELS[job.audit_type]}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap px-6 py-4 text-muted">{formatDateTime(job.created_at)}</td>
                      <td className="px-6 py-4">
                        <AuditStatusBadge status={job.status} />
                        {job.status === "completed" ? (
                          <Badge tone={job.review_status === "approved" ? "green" : job.review_status === "rejected" ? "red" : "amber"} className="ml-1.5">
                            {job.review_status === "approved" ? "Client can see" : job.review_status === "rejected" ? "Rejected" : "Needs review"}
                          </Badge>
                        ) : null}
                        {job.status === "running" && job.stage && !isStalledRun(job) ? (
                          <p className="mt-1 text-xs text-muted">
                            {AUDIT_STAGE_LABELS[job.stage]} · {job.progress}%
                          </p>
                        ) : null}
                        {isStalledRun(job) ? <p className="mt-1 text-xs text-red-600">Stopped before finishing</p> : null}
                        {job.status === "failed" && job.error_message ? <p className="mt-1 max-w-64 text-xs text-red-600">{job.error_message}</p> : null}
                      </td>
                      <td className="px-6 py-4">{job.status === "completed" ? <ScoreBadge score={job.overall_score} /> : <span className="text-muted">–</span>}</td>
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-2">
                          {job.status === "completed" ? (
                            <Link href={`/audits/${job.id}`} className="inline-flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-brand-600 hover:text-brand-700">
                              <FileText className="size-4" aria-hidden /> Report
                            </Link>
                          ) : (
                            <Link href={`/audits/${job.id}`} className="whitespace-nowrap text-sm text-muted hover:text-navy-900">
                              Details
                            </Link>
                          )}
                          {ws.canWrite && engineReady && canRunAudit(job) ? <RunAuditButton jobId={job.id} retry={job.status !== "queued"} /> : null}
                          {ws.canWrite && job.status === "queued" ? <CancelAuditButton jobId={job.id} /> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState icon={ScanSearch} title="No audit jobs yet" description="Start an audit for a brand to see its status here." />
          )}
        </Card>
      </div>
    </>
  );
}
