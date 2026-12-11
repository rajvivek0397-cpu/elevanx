import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronLeft, ChevronRight, Info } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ListingEditor, WriteOneButton } from "@/components/listings/listing-editor";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getListingForItem } from "@/lib/services/listing-content";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { LISTING_STATUS_LABELS, factLabel } from "@/lib/domain/listing-content";
import { formatDateTime } from "@/lib/domain/format";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Review listing" };
export const maxDuration = 120;

const STATUS_TONE = { none: "neutral", draft: "amber", approved: "green" } as const;

function FactValue({ value }: { value: unknown }) {
  if (Array.isArray(value)) {
    return (
      <ul className="list-disc space-y-0.5 pl-4">
        {value.map((v, i) => (
          <li key={i}>{String(v)}</li>
        ))}
      </ul>
    );
  }
  if (value && typeof value === "object") {
    return (
      <ul className="space-y-0.5">
        {Object.entries(value).map(([k, v]) => (
          <li key={k}>
            <span className="text-muted">{k}:</span> {String(v)}
          </li>
        ))}
      </ul>
    );
  }
  return <>{String(value)}</>;
}

export default async function ListingItemPage({ params }: { params: Promise<{ runId: string; itemId: string }> }) {
  const { runId, itemId } = await params;
  if (!uuidSchema.safeParse(runId).success || !uuidSchema.safeParse(itemId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getListingForItem(await createClient(), ws, runId, itemId);
  if (!data) notFound();
  const { run, item, facts, listing, position } = data;
  const status = listing?.status ?? "none";
  const href = (id: string) => `/listings/${runId}/${id}`;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href={`/listings/${runId}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
          <ArrowLeft className="size-4" aria-hidden /> All SKUs for {run.brands?.name ?? "this brand"}
        </Link>
        <nav className="flex items-center gap-2 text-sm" aria-label="SKU navigation">
          {position.prev ? (
            <Link href={href(position.prev)} className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 font-medium hover:bg-canvas">
              <ChevronLeft className="size-4" aria-hidden /> Previous
            </Link>
          ) : null}
          <span className="tabular-nums text-muted">
            SKU {position.index} of {position.total}
          </span>
          {position.next ? (
            <Link href={href(position.next)} className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 font-medium hover:bg-canvas">
              Next <ChevronRight className="size-4" aria-hidden />
            </Link>
          ) : null}
        </nav>
      </div>

      <div className="mb-6">
        <p className="eyebrow mb-1 text-brand-600">Listing review</p>
        <h1 className="flex flex-wrap items-center gap-3 font-display text-2xl font-extrabold text-navy-900">
          <span className="font-mono text-xl">{item.sku || "No SKU"}</span>
          <Badge tone={STATUS_TONE[status]}>{LISTING_STATUS_LABELS[status]}</Badge>
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-muted">{item.name}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader
            title="Listing content"
            description={
              listing
                ? [
                    listing.reused ? "Reused from earlier content for the same product details" : `Written by ${listing.ai_model ?? "Claude"}`,
                    listing.edited ? "edited by your team" : null,
                    `last saved ${formatDateTime(listing.updated_at)}`,
                    listing.approved_at ? `approved ${formatDateTime(listing.approved_at)}` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : "Not written yet"
            }
          />
          <CardBody>
            {listing ? (
              <ListingEditor
                key={listing.updated_at}
                listingId={listing.id}
                initial={listing.content}
                original={listing.ai_content}
                facts={facts}
                approved={listing.status === "approved"}
                canWrite={ws.canWrite}
                nextHref={position.next ? href(position.next) : null}
              />
            ) : ws.canWrite ? (
              isClaudeConfigured() ? (
                <WriteOneButton runId={runId} itemId={item.id} />
              ) : (
                <Alert tone="info">
                  <strong className="font-semibold">AI writing is switched off.</strong> Add <code>ANTHROPIC_API_KEY</code> to the server&apos;s environment settings.
                </Alert>
              )
            ) : (
              <p className="text-sm text-muted">No content yet. Ask a team member with edit access to write it.</p>
            )}
          </CardBody>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Product facts" description="The only details the AI was allowed to use. Check the copy against these." />
            <CardBody>
              <dl className="space-y-3 text-sm">
                {Object.entries(facts).map(([k, v]) => (
                  <div key={k}>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{factLabel(k)}</dt>
                    <dd className="mt-0.5 break-words text-navy-900">
                      <FactValue value={v} />
                    </dd>
                  </div>
                ))}
              </dl>
            </CardBody>
          </Card>

          {listing?.content.facts_needed.length ? (
            <Card>
              <CardHeader
                title={
                  <span className="inline-flex items-center gap-2">
                    <Info className="size-4 text-brand-500" aria-hidden /> Ask the brand for
                  </span>
                }
                description="Details the listing would benefit from but that aren't in the sheet."
              />
              <CardBody>
                <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
                  {listing.content.facts_needed.map((f, i) => (
                    <li key={i}>{f}</li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
