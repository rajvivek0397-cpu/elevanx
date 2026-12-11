import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, FileSearch } from "lucide-react";
import { buttonClass, ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { ListingWorkbench } from "@/components/listings/listing-workbench";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getListingRun } from "@/lib/services/listing-content";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { formatDateTime, formatNumber } from "@/lib/domain/format";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Listings" };
// Writing runs as a Server Action on this page: allow time for one Claude call.
export const maxDuration = 120;

export default async function ListingRunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  if (!uuidSchema.safeParse(runId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getListingRun(await createClient(), ws, runId);
  if (!data) notFound();
  const { run, rows } = data;

  const written = rows.filter((r) => r.status !== "none").length;
  const approved = rows.filter((r) => r.status === "approved").length;
  const toCheck = rows.filter((r) => r.status === "draft" && r.warnings > 0).length;

  return (
    <>
      <Link href="/listings" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Listings & content
      </Link>

      <PageHeader
        eyebrow="Listings & content"
        title={run.brands?.name ?? "Brand"}
        description={`${run.file_name} · analysed ${formatDateTime(run.created_at)}`}
        actions={
          <>
            <ButtonLink href={`/intelligence/${run.id}`} variant="secondary">
              <FileSearch className="size-4" aria-hidden /> Product analysis
            </ButtonLink>
            {approved ? (
              <a href={`/listings/${run.id}/export`} download className={buttonClass("primary")}>
                <Download className="size-4" aria-hidden /> Export {approved} approved (CSV)
              </a>
            ) : null}
          </>
        }
      >
        <HeroStats
          items={[
            { label: "SKUs", value: formatNumber(rows.length) },
            { label: "Written", value: formatNumber(written) },
            { label: "Approved", value: formatNumber(approved) },
            { label: "Drafts with checks", value: formatNumber(toCheck) },
          ]}
        />
      </PageHeader>

      <Card>
        <CardHeader
          title="Every SKU"
          description="Claude writes a few SKUs at a time with a low-cost model. SKUs whose details match earlier content for this brand reuse it at no cost. Open a SKU to edit and approve it."
        />
        <ListingWorkbench runId={run.id} rows={rows} canWrite={ws.canWrite} claudeReady={isClaudeConfigured()} />
      </Card>
    </>
  );
}
