import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, PackageX, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { ReturnsReportButton } from "@/components/returns/report-button";
import { ReturnsReportView, ReturnsTables, returnsHeroStats } from "@/components/returns/returns-view";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrandReturns } from "@/lib/services/returns";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { formatDate, formatDateTime, formatNumber } from "@/lib/domain/format";
import { MARKETPLACE_LABELS } from "@/lib/domain/marketplace-report";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Returns & RTO" };
// Writing the report runs as a Server Action on this page: allow time for one Claude call.
export const maxDuration = 120;

export default async function BrandReturnsPage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getBrandReturns(await createClient(), ws, brandId);
  if (!data) notFound();
  const { brand, uploads, analysis, report } = data;
  const uploadHref = `/audits/marketplace/${brand.id}#upload`;
  const hasData = Boolean(analysis && (analysis.totals.shipped || analysis.totals.customerReturns || analysis.totals.rto));

  return (
    <>
      <Link href="/returns" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Returns & RTO
      </Link>

      <PageHeader
        eyebrow="Returns & RTO"
        title={brand.name}
        description="Customer returns and RTO kept apart, with the money they cost. All worked out by plain code from the uploaded orders and returns reports."
        actions={
          <ButtonLink href={uploadHref} variant="secondary">
            <Upload className="size-4" aria-hidden /> Upload reports
          </ButtonLink>
        }
      >
        {analysis && hasData ? <HeroStats items={returnsHeroStats(analysis)} /> : null}
      </PageHeader>

      {!analysis ? (
        <Card>
          <EmptyState
            icon={PackageX}
            title="Run the Returns & RTO database update"
            description="Run supabase/sql-editor/2026-12-12-returns-rto-4-steps.sql in the Supabase SQL editor, then upload the orders and returns reports again."
          />
        </Card>
      ) : (
        <>
          {!hasData ? (
            <Alert tone="info" className="mb-6">
              No orders or returns for {brand.name} yet. Reports are uploaded in one place for every agent: go to{" "}
              <Link href={uploadHref} className="font-semibold underline">
                Brand audits → Marketplace reports → {brand.name}
              </Link>{" "}
              and upload the Amazon or Flipkart orders report (with order IDs) and the returns report. Orders reports uploaded before this agent existed need to be uploaded once
              more. Try the Steelnest sample files to see how it works.
            </Alert>
          ) : (
            <ReturnsTables analysis={analysis} audience="agency" />
          )}

          <Card className="mb-6">
            <CardHeader
              title="Recommendations"
              description="Claude reads the numbers above and writes what to fix. It doesn't calculate anything itself. Clients see this report in their portal."
              action={report ? <Badge tone={report.stale ? "amber" : "green"}>{report.stale ? "Numbers changed since this report" : `Written ${formatDateTime(report.updatedAt)}`}</Badge> : null}
            />
            <CardBody className="space-y-6">
              {report ? <ReturnsReportView report={report.content} model={report.model} /> : <p className="text-sm text-muted">No report yet. Upload the reports first, then write the report.</p>}
              {ws.canWrite ? (
                isClaudeConfigured() ? (
                  hasData ? (
                    <ReturnsReportButton brandId={brand.id} hasReport={Boolean(report)} stale={report?.stale ?? false} />
                  ) : null
                ) : (
                  <p className="text-sm text-amber-700">AI reports are off: add ANTHROPIC_API_KEY on the server. The numbers and tables above still work.</p>
                )
              ) : null}
            </CardBody>
          </Card>
        </>
      )}

      <Card>
        <CardHeader
          title="Reports used"
          description="Orders and returns reports uploaded under Brand audits → Marketplace reports. Removing a report there removes its orders and returns."
          action={
            <ButtonLink href={uploadHref} variant="secondary">
              Manage reports
            </ButtonLink>
          }
        />
        {uploads.length ? (
          <ul className="divide-y divide-line px-6 pb-4 text-sm">
            {uploads.map((u) => (
              <li key={u.id} className="py-3">
                <span className="break-all font-medium text-navy-900">{u.file_name}</span>
                <span className="block text-xs text-muted">
                  {MARKETPLACE_LABELS[u.marketplace]} {u.kind === "returns" ? "returns" : "sales / orders"}
                  {u.period_start && u.period_end ? ` · ${formatDate(u.period_start)} to ${formatDate(u.period_end)}` : ""} · {formatNumber(u.row_count)}{" "}
                  {u.kind === "returns" ? "return lines" : "SKUs"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-6 pb-5 text-sm text-muted">None yet.</p>
        )}
      </Card>
    </>
  );
}
