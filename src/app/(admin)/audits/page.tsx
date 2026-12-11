import type { Metadata } from "next";
import Link from "next/link";
import { Building2, Globe, ListChecks, ScanSearch, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { AuditStatusBadge } from "@/components/status-badges";
import { AuditRequestForm } from "@/components/audits/audit-request-form";
import { CancelAuditButton } from "@/components/audits/cancel-audit-button";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listBrandOptions } from "@/lib/services/brands";
import { countAuditJobsByStatus, listAuditJobs } from "@/lib/services/audits";
import { formatDateTime, formatNumber, hostnameOf } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Brand audits" };

const STEPS = [
  { icon: Building2, title: "Pick a brand", text: "Choose a client brand. Its website is filled in from the brand profile." },
  { icon: Globe, title: "Confirm the website", text: "Adjust the URL for this audit if the storefront lives elsewhere." },
  { icon: ListChecks, title: "Track the job", text: "The job is recorded and its status is shown in the list below." },
  { icon: Sparkles, title: "Findings arrive later", text: "Findings appear once the Brand Health Audit agent is released." },
];

export default async function AuditsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const [brands, jobs, counts] = await Promise.all([listBrandOptions(supabase, ws), listAuditJobs(supabase, ws), countAuditJobsByStatus(supabase, ws)]);

  return (
    <>
      <PageHeader eyebrow="Brand health" title="Brand audit workspace" description="Request a brand health audit for any client and track every job from one place.">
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

      <Alert tone="info" className="mb-8">
        <strong className="font-semibold">The audit engine is not connected yet.</strong> Jobs you start here are recorded and stay <em>Queued</em> until the Brand Health Audit
        agent is released. No findings are generated or shown in the meantime.
      </Alert>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1 lg:self-start">
          <CardHeader title="New audit" description="Queue a brand health audit" />
          <CardBody>
            {!ws.canWrite ? (
              <p className="text-sm text-muted">Your role is read-only, so you can view audits but not start them.</p>
            ) : brands.length ? (
              <AuditRequestForm brands={brands} defaultBrandId={typeof sp.brand === "string" ? sp.brand : undefined} />
            ) : (
              <EmptyState icon={Building2} title="No brands yet" description="Add a brand before requesting an audit." action={<ButtonLink href="/brands/new">Add brand</ButtonLink>} />
            )}
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Audit jobs" description="Most recent first" action={<span className="rounded-full bg-canvas px-2.5 py-1 text-xs font-semibold text-navy-700">{formatNumber(counts.total)} total</span>} />
          {jobs.length ? (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="border-b border-line bg-canvas/60 text-xs uppercase tracking-wider text-muted">
                  <tr>
                    <th scope="col" className="px-6 py-3 font-semibold">Brand</th>
                    <th scope="col" className="px-6 py-3 font-semibold">Website</th>
                    <th scope="col" className="px-6 py-3 font-semibold">Requested</th>
                    <th scope="col" className="px-6 py-3 font-semibold">Status</th>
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
                      <td className="px-6 py-4 text-navy-800">{hostnameOf(job.website_url)}</td>
                      <td className="whitespace-nowrap px-6 py-4 text-muted">{formatDateTime(job.created_at)}</td>
                      <td className="px-6 py-4">
                        <AuditStatusBadge status={job.status} />
                        {job.error_message ? <p className="mt-1 text-xs text-red-600">{job.error_message}</p> : null}
                      </td>
                      <td className="px-6 py-4 text-right">{ws.canWrite && job.status === "queued" ? <CancelAuditButton jobId={job.id} /> : null}</td>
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
