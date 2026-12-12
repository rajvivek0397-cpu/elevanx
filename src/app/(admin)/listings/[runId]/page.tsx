import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download, FileSearch } from "lucide-react";
import { buttonClass, ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { ListingWorkbench } from "@/components/listings/listing-workbench";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getCatalogue, getListingRun } from "@/lib/services/listing-content";
import { AskBrandButton } from "@/components/listings/catalogue-actions";
import { LISTING_MARKETPLACES, LISTING_TEMPLATES, RULE_BASIS_LABELS } from "@/lib/domain/marketplace-templates";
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
  const supabase = await createClient();
  const [data, catalogue] = await Promise.all([getListingRun(supabase, ws, runId), getCatalogue(supabase, ws, runId)]);
  if (!data) notFound();
  const { run, rows } = data;
  const needDetails = catalogue?.rows.filter((r) => r.missing.length).length ?? 0;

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
            {approved
              ? LISTING_MARKETPLACES.map((m) => (
                  <a key={m} href={`/listings/${run.id}/export?marketplace=${m}`} download className={buttonClass("primary")}>
                    <Download className="size-4" aria-hidden /> {LISTING_TEMPLATES[m].label}: {approved} approved
                  </a>
                ))
              : null}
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

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader
            title="Missing product details"
            description="ElevanX never invents ingredients, sizes, certifications or claims. Ask the brand; they answer in their portal or fill in the sheet."
          />
          <CardBody className="space-y-3 text-sm">
            <p className="text-navy-800">
              {needDetails ? `${needDetails} of ${rows.length} SKUs are missing details marketplaces or the law require.` : "No SKU is missing required details."}
            </p>
            <div className="flex flex-wrap items-start gap-2">
              {ws.canWrite && needDetails ? <AskBrandButton runId={run.id} skus={needDetails} /> : null}
              {needDetails ? (
                <a href={`/listings/${run.id}/export?kind=missing`} download className={buttonClass("secondary", "md")}>
                  <Download className="size-4" aria-hidden /> Missing details sheet
                </a>
              ) : null}
            </div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Full catalogue export" description="Every written SKU in each marketplace's own template, with status (Approved or Pending approval), category, attributes, image brief and missing details." />
          <CardBody className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-2">
              {LISTING_MARKETPLACES.map((m) => (
                <a key={m} href={`/listings/${run.id}/export?marketplace=${m}&scope=all`} download className={buttonClass("secondary", "md")}>
                  <Download className="size-4" aria-hidden /> {LISTING_TEMPLATES[m].label} catalogue
                </a>
              ))}
            </div>
            <details className="text-xs text-muted">
              <summary className="cursor-pointer font-semibold text-navy-800">Template rules checked on every draft</summary>
              {LISTING_MARKETPLACES.map((m) => (
                <div key={m} className="mt-2">
                  <p className="font-semibold text-navy-900">{LISTING_TEMPLATES[m].label}</p>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {LISTING_TEMPLATES[m].rules.map((r) => (
                      <li key={r.id}>
                        {r.text} <span className="text-muted">({RULE_BASIS_LABELS[r.basis]})</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </details>
          </CardBody>
        </Card>
      </div>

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
