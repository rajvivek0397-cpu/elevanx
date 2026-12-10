import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ScanSearch } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { AuditStatusBadge } from "@/components/status-badges";
import { AuditRequestForm } from "@/components/audits/audit-request-form";
import { CancelAuditButton } from "@/components/audits/cancel-audit-button";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listBrandOptions } from "@/lib/services/brands";
import { listAuditJobs } from "@/lib/services/audits";
import { formatDateTime, hostnameOf } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Brand audits" };

export default async function AuditsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const [brands, jobs] = await Promise.all([listBrandOptions(supabase, ws), listAuditJobs(supabase, ws)]);

  return (
    <>
      <PageHeader title="Brand audit workspace" description="Request a brand health audit and track the job's status." />

      <Alert tone="info" className="mb-6">
        <strong className="font-semibold">The audit engine is not connected yet.</strong> Jobs you start here are recorded and stay <em>Queued</em> until the Brand Health Audit
        agent is released. No findings are generated or shown in the meantime.
      </Alert>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1 lg:self-start">
          <CardHeader title="New audit" />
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
          <CardHeader title="Audit jobs" description="Most recent first" />
          {jobs.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="px-5 py-3 font-medium">Brand</th>
                    <th scope="col" className="px-5 py-3 font-medium">Website</th>
                    <th scope="col" className="px-5 py-3 font-medium">Requested</th>
                    <th scope="col" className="px-5 py-3 font-medium">Status</th>
                    <th scope="col" className="px-5 py-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {jobs.map((job) => (
                    <tr key={job.id}>
                      <td className="px-5 py-3">
                        <Link href={`/brands/${job.brand_id}`} className="font-medium text-navy-900 hover:text-brand-600">
                          {job.brands?.name}
                        </Link>
                      </td>
                      <td className="px-5 py-3 text-navy-800">{hostnameOf(job.website_url)}</td>
                      <td className="px-5 py-3 text-muted">{formatDateTime(job.created_at)}</td>
                      <td className="px-5 py-3">
                        <AuditStatusBadge status={job.status} />
                        {job.error_message ? <p className="mt-1 text-xs text-red-600">{job.error_message}</p> : null}
                      </td>
                      <td className="px-5 py-3 text-right">{ws.canWrite && job.status === "queued" ? <CancelAuditButton jobId={job.id} /> : null}</td>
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
