import type { Metadata } from "next";
import { MessageSquarePlus } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { RequestStatusBadge } from "@/components/portal/badges";
import { AnswerForm, RequestForm } from "@/components/portal/forms";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listRequests } from "@/lib/services/client-portal";
import { answerRequestAction, sendRequestAction } from "@/lib/actions/client-portal";
import { labelOf, REQUEST_CATEGORIES } from "@/lib/domain/client-portal";
import { formatDateTime } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Requests" };

export default async function PortalRequests({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  const { brand, canAct } = await requireClientBrand(brandId);
  const all = await listRequests(await createClient(), brandId);
  const asked = all.filter((r) => r.raised_by === "elevanx");
  const requests = all.filter((r) => r.raised_by !== "elevanx");

  return (
    <>
      <PageHeader eyebrow="Requests" title={`Ask ${brand.agencyName}`} description="Price changes, listing fixes, new reports: send it here and track the reply." />
      {canAct ? (
        <Card className="mb-6">
          <CardHeader title="New request" />
          <CardBody>
            <RequestForm action={sendRequestAction} brandId={brandId} />
          </CardBody>
        </Card>
      ) : null}
      {asked.length ? (
        <Card className="mb-6">
          <CardHeader title={`${brand.agencyName} needs details from you`} description="We never make up product facts. Listings that need these details stay on hold until you confirm them." />
          <ul className="divide-y divide-line text-sm">
            {asked.map((r) => (
              <li key={r.id} className="space-y-2 px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-navy-900">{r.title}</p>
                  <RequestStatusBadge status={r.status} />
                </div>
                <p className="text-xs text-muted">
                  {labelOf(REQUEST_CATEGORIES, r.category)} · {formatDateTime(r.created_at)}
                </p>
                {r.details ? <p className="whitespace-pre-line text-navy-800">{r.details}</p> : null}
                {r.client_answer ? (
                  <p className="whitespace-pre-line rounded-xl bg-emerald-50 px-4 py-2.5 text-navy-800">
                    <span className="font-semibold">Your answer:</span> {r.client_answer}
                  </p>
                ) : null}
                {r.response ? (
                  <p className="rounded-xl bg-brand-50 px-4 py-2.5 text-navy-800">
                    <span className="font-semibold">{brand.agencyName}:</span> {r.response}
                  </p>
                ) : null}
                {canAct && (r.status === "open" || r.status === "in_progress") ? <AnswerForm action={answerRequestAction} brandId={brandId} requestId={r.id} /> : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      <Card>
        <CardHeader title="Your requests" />
        {requests.length ? (
          <ul className="divide-y divide-line text-sm">
            {requests.map((r) => (
              <li key={r.id} className="space-y-1.5 px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-navy-900">{r.title}</p>
                  <RequestStatusBadge status={r.status} />
                </div>
                <p className="text-xs text-muted">
                  {labelOf(REQUEST_CATEGORIES, r.category)} · {formatDateTime(r.created_at)}
                </p>
                {r.details ? <p className="whitespace-pre-line text-navy-800">{r.details}</p> : null}
                {r.response ? (
                  <p className="rounded-xl bg-brand-50 px-4 py-2.5 text-navy-800">
                    <span className="font-semibold">{brand.agencyName}:</span> {r.response}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={MessageSquarePlus} title="No requests yet" />
        )}
      </Card>
    </>
  );
}
