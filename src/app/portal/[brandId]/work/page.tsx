import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, FileText, Paperclip } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ScoreBadge } from "@/components/audits/report";
import { ApprovalStatusBadge, formatBytes } from "@/components/portal/badges";
import { DecisionForm } from "@/components/portal/forms";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listApprovals, listFiles, listFinishedAudits } from "@/lib/services/client-portal";
import { decideApprovalAction } from "@/lib/actions/client-portal";
import { APPROVAL_KINDS, labelOf } from "@/lib/domain/client-portal";
import { formatDate, formatDateTime } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Approvals & reports" };

export default async function PortalWork({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  const { brand, canAct } = await requireClientBrand(brandId);
  const supabase = await createClient();
  const [approvals, audits, files] = await Promise.all([listApprovals(supabase, brandId), listFinishedAudits(supabase, brandId), listFiles(supabase, brandId)]);
  const pending = approvals.filter((a) => a.status === "pending");
  const decided = approvals.filter((a) => a.status !== "pending");
  const reports = files.filter((f) => f.uploaded_side === "agency" && f.category === "report");

  return (
    <>
      <PageHeader eyebrow="Work with your account team" title="Approvals & reports" description={`Work ${brand.agencyName} has sent for your sign-off, and finished reports.`} />

      <Card className="mb-6">
        <CardHeader title="Waiting for your approval" description={canAct ? "Approve, or say what should change." : "Your login can view these but not approve them."} />
        {pending.length ? (
          <ul className="divide-y divide-line">
            {pending.map((a) => (
              <li key={a.id} className="space-y-3 px-6 py-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-display text-base font-bold text-navy-900">{a.title}</p>
                    <p className="text-xs text-muted">
                      {labelOf(APPROVAL_KINDS, a.kind)} · sent {formatDateTime(a.created_at)}
                    </p>
                  </div>
                  <ApprovalStatusBadge status={a.status} />
                </div>
                {a.content ? <div className="max-h-80 overflow-y-auto whitespace-pre-line rounded-xl bg-canvas/70 px-4 py-3 text-sm text-navy-800">{a.content}</div> : null}
                {a.uploaded_files ? (
                  <a href={`/files/${a.uploaded_files.id}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600">
                    <Paperclip className="size-4" aria-hidden /> {a.uploaded_files.file_name}
                  </a>
                ) : null}
                {canAct ? <DecisionForm action={decideApprovalAction} brandId={brandId} approvalId={a.id} /> : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={CheckCircle2} title="Nothing waiting" description="You're all caught up." />
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Reports" description="Brand health audits and reports shared with you." />
          {audits.length || reports.length ? (
            <ul className="divide-y divide-line text-sm">
              {audits.map((a) => (
                <li key={a.id}>
                  {a.audit_type === "launch" ? (
                    <span className="flex items-center justify-between gap-2 px-5 py-3">
                      <span>
                        <span className="font-medium text-navy-900">Launch readiness audit</span>
                        <span className="block text-xs text-muted">{formatDate(a.completed_at ?? a.created_at)}</span>
                      </span>
                      {a.overall_score !== null ? <ScoreBadge score={a.overall_score} /> : null}
                    </span>
                  ) : (
                    <Link href={`/portal/${brandId}/audits/${a.id}`} className="flex items-center justify-between gap-2 px-5 py-3 hover:bg-canvas/60">
                      <span>
                        <span className="font-medium text-navy-900">Website audit</span>
                        <span className="block text-xs text-muted">{formatDate(a.completed_at ?? a.created_at)} · open report</span>
                      </span>
                      {a.overall_score !== null ? <ScoreBadge score={a.overall_score} /> : null}
                    </Link>
                  )}
                </li>
              ))}
              {reports.map((f) => (
                <li key={f.id}>
                  <a href={`/files/${f.id}`} className="flex items-center justify-between gap-2 px-5 py-3 hover:bg-canvas/60">
                    <span className="flex items-center gap-2">
                      <FileText className="size-4 text-brand-600" aria-hidden />
                      <span>
                        <span className="font-medium text-navy-900">{f.file_name}</span>
                        <span className="block text-xs text-muted">
                          {formatDate(f.created_at)} · {formatBytes(f.size_bytes)}
                        </span>
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-6 py-8 text-center text-sm text-muted">No reports shared yet. Monthly reports appear here.</p>
          )}
        </Card>

        <Card>
          <CardHeader title="Decided" />
          {decided.length ? (
            <ul className="divide-y divide-line text-sm">
              {decided.map((a) => (
                <li key={a.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-navy-900">{a.title}</span>
                    <ApprovalStatusBadge status={a.status} />
                  </div>
                  {a.client_comment ? <p className="mt-1 text-xs text-muted">Your comment: {a.client_comment}</p> : null}
                  {a.decided_at ? <p className="text-xs text-muted">{formatDateTime(a.decided_at)}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <CardBody className="text-center text-sm text-muted">Nothing decided yet.</CardBody>
          )}
        </Card>
      </div>
      <p className="mt-6 text-sm text-muted">
        Need something else? <Link href={`/portal/${brandId}/requests`} className="font-semibold text-brand-600">Send a request</Link>.
      </p>
    </>
  );
}
