import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText, Paperclip } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { ApprovalStatusBadge, RequestStatusBadge, formatBytes } from "@/components/portal/badges";
import { UploadForm } from "@/components/portal/forms";
import { ApprovalForm, CancelInviteButton, DeleteFileButton, InviteForm, RemoveClientButton, RequestReplyForm, SubscriptionForm, WithdrawApprovalButton } from "@/components/clients/forms";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrand } from "@/lib/services/brands";
import { getBrandSubscription, listBrandClients, listBrandFiles, listOrgApprovals, listOrgRequests } from "@/lib/services/client-collab";
import { staffUploadAction } from "@/lib/actions/client-admin";
import { APPROVAL_KINDS, FILE_CATEGORIES, labelOf, REQUEST_CATEGORIES } from "@/lib/domain/client-portal";
import { canDeleteBrands } from "@/lib/domain/constants";
import { formatDateTime } from "@/lib/domain/format";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Client portal settings" };

export default async function BrandClientPage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const brand = await getBrand(supabase, ws, brandId);
  if (!brand) notFound();
  const [clients, plan, files, approvals, requests] = await Promise.all([
    listBrandClients(supabase, ws, brandId),
    getBrandSubscription(supabase, ws, brandId),
    listBrandFiles(supabase, ws, brandId),
    listOrgApprovals(supabase, ws, { brandId }),
    listOrgRequests(supabase, ws, { brandId }),
  ]);

  return (
    <>
      <Link href="/clients" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Command centre
      </Link>
      <PageHeader
        eyebrow="Client portal"
        title={brand.name}
        description="Who at the brand can sign in, their plan, shared documents, approvals and requests."
        actions={
          <>
            <ButtonLink href={`/brands/${brand.id}`} variant="secondary">
              Brand profile
            </ButtonLink>
            <ButtonLink href={`/brands/${brand.id}/report`} variant="secondary">
              <FileText className="size-4" aria-hidden /> Monthly report
            </ButtonLink>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Client logins" description="Each person sees only this brand. They sign up with the invited email." />
          <CardBody className="space-y-4">
            {clients.members.length || clients.invites.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line text-sm">
                {clients.members.map((m) => (
                  <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <span>
                      <span className="font-medium text-navy-900">{m.email ?? "Client user"}</span>
                      <span className="ml-2">
                        <Badge tone="green">{m.role === "client_admin" ? "Full access" : "View only"}</Badge>
                      </span>
                    </span>
                    {ws.canWrite ? <RemoveClientButton userId={m.user_id} brandId={brandId} /> : null}
                  </li>
                ))}
                {clients.invites.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                    <span>
                      <span className="font-medium text-navy-900">{i.email}</span>
                      <span className="ml-2">
                        <Badge tone="amber">Invited, not signed up yet</Badge>
                      </span>
                    </span>
                    {ws.canWrite ? <CancelInviteButton inviteId={i.id} brandId={brandId} /> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No client logins yet.</p>
            )}
            {ws.canWrite ? <InviteForm brandId={brandId} /> : null}
            <Alert>
              Send the client the sign-up link (your ElevanX address followed by <code>/signup</code>). After they confirm their email and sign in, they land in their own
              portal and see only {brand.name}.
            </Alert>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Plan and services" />
          <CardBody>
            <SubscriptionForm
              brandId={brandId}
              canEdit={canDeleteBrands(ws.role)}
              plan={
                plan
                  ? { ...plan, monthly_fee: Number(plan.monthly_fee), ai_budget_usd: plan.ai_budget_usd === null ? null : Number(plan.ai_budget_usd) }
                  : null
              }
            />
          </CardBody>
        </Card>

        <Card id="approvals">
          <CardHeader title="Send for approval" description="The client approves or asks for changes in their portal." />
          <CardBody className="space-y-4">
            {ws.canWrite ? <ApprovalForm brandId={brandId} files={files.map((f) => ({ id: f.id, file_name: f.file_name }))} /> : null}
            {approvals.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line text-sm">
                {approvals.map((a) => (
                  <li key={a.id} className="space-y-1 px-4 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-navy-900">{a.title}</span>
                      <span className="flex items-center gap-2">
                        <ApprovalStatusBadge status={a.status} />
                        {a.status === "pending" && ws.canWrite ? <WithdrawApprovalButton id={a.id} brandId={brandId} /> : null}
                      </span>
                    </div>
                    <p className="text-xs text-muted">
                      {labelOf(APPROVAL_KINDS, a.kind)} · {formatDateTime(a.created_at)}
                      {a.uploaded_files ? (
                        <>
                          {" · "}
                          <a href={`/files/${a.uploaded_files.id}`} className="inline-flex items-center gap-1 text-brand-600">
                            <Paperclip className="size-3" aria-hidden />
                            {a.uploaded_files.file_name}
                          </a>
                        </>
                      ) : null}
                    </p>
                    {a.client_comment ? <p className="rounded-lg bg-canvas px-3 py-1.5 text-navy-800">Client: {a.client_comment}</p> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </CardBody>
        </Card>

        <Card id="requests">
          <CardHeader title="Requests" description="Requests from the client, and details ElevanX asked the client for." />
          {requests.length ? (
            <ul className="divide-y divide-line text-sm">
              {requests.map((r) => (
                <li key={r.id} className="space-y-2 px-6 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-navy-900">{r.title}</span>
                    <RequestStatusBadge status={r.status} />
                  </div>
                  <p className="text-xs text-muted">
                    {r.raised_by === "elevanx" ? "Asked by ElevanX · " : ""}
                    {labelOf(REQUEST_CATEGORIES, r.category)} · {formatDateTime(r.created_at)}
                  </p>
                  {r.details ? <p className="whitespace-pre-line text-navy-800">{r.details}</p> : null}
                  {r.client_answer ? (
                    <p className="whitespace-pre-line rounded-xl bg-emerald-50 px-4 py-2.5 text-navy-800">
                      <span className="font-semibold">Client answered{r.answered_at ? ` ${formatDateTime(r.answered_at)}` : ""}:</span> {r.client_answer}
                    </p>
                  ) : null}
                  {ws.canWrite ? <RequestReplyForm id={r.id} brandId={brandId} status={r.status} response={r.response} /> : r.response ? <p>Reply: {r.response}</p> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-6 py-8 text-center text-sm text-muted">No requests yet.</p>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Documents" description="Files shared with the client. Upload monthly reports as type “Report” so they appear under the client's reports." />
          <div className="grid gap-6 p-6 lg:grid-cols-[1fr_1.4fr]">
            {ws.canWrite ? <UploadForm action={staffUploadAction} brandId={brandId} submitLabel="Upload and share" /> : <div />}
            {files.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line text-sm">
                {files.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <a href={`/files/${f.id}`} className="min-w-0 hover:text-brand-600">
                      <span className="block truncate font-medium text-navy-900">{f.file_name}</span>
                      <span className="text-xs text-muted">
                        {labelOf(FILE_CATEGORIES, f.category)} · {formatBytes(f.size_bytes)} · {f.uploaded_side === "client" ? "from client" : "from agency"} · {formatDateTime(f.created_at)}
                      </span>
                    </a>
                    {ws.canWrite ? <DeleteFileButton fileId={f.id} brandId={brandId} /> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">No documents yet.</p>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
