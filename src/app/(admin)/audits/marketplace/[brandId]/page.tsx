import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ScanSearch, TrendingUp } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { MarketplaceUploader } from "@/components/audits/marketplace-uploader";
import { MarketplaceLeakageView } from "@/components/audits/marketplace-leakage";
import { DeleteMarketplaceReportButton } from "@/components/audits/delete-marketplace-report-button";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrandMarketplaceReports } from "@/lib/services/marketplace-reports";
import { formatDate, formatDateTime, formatNumber } from "@/lib/domain/format";
import { MARKETPLACE_LABELS } from "@/lib/domain/marketplace-report";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Marketplace reports" };

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export default async function BrandMarketplaceReportsPage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getBrandMarketplaceReports(await createClient(), ws, brandId);
  if (!data) notFound();
  const { brand, uploads, leakage, catalogueSkus } = data;
  const listings = leakage?.marketplaces.reduce((a, m) => a + m.listings, 0) ?? 0;
  const monthlySales = leakage?.marketplaces.reduce((a, m) => a + (m.monthly_revenue ?? 0), 0) ?? 0;

  return (
    <>
      <Link href="/audits/marketplace" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Marketplace reports
      </Link>

      <PageHeader
        eyebrow="Marketplace reports"
        title={brand.name}
        description="Amazon and Flipkart seller reports used by the Brand Health Audit. Every rupee figure below is worked out from these files by plain code."
        actions={
          <>
            <ButtonLink href={`/performance/${brand.id}`} variant="secondary">
              <TrendingUp className="size-4" aria-hidden /> Performance trends
            </ButtonLink>
            <ButtonLink href={`/audits?brand=${brand.id}`} variant="secondary">
              <ScanSearch className="size-4" aria-hidden /> Run an audit
            </ButtonLink>
          </>
        }
      >
        <HeroStats
          items={[
            { label: "Reports", value: formatNumber(uploads.length) },
            { label: "Listings checked", value: formatNumber(listings) },
            { label: "Marketplace sales / month", value: monthlySales ? rupees(monthlySales) : "—" },
            { label: "Leaking / month", value: leakage ? rupees(leakage.monthly_loss) : "—" },
          ]}
        />
      </PageHeader>

      {!catalogueSkus ? (
        <Alert tone="info" className="mb-6">
          {brand.name} has no products in the catalogue yet. Price checks against your price list and &ldquo;not listed&rdquo; checks need the catalogue: import products to switch them on.
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-5">
        <Card id="upload" className="scroll-mt-6 lg:col-span-3">
          <CardHeader title="Upload a report" description="Amazon or Flipkart: listings, sales and orders, or returns and RTO. Excel, CSV or tab-separated .txt." />
          <CardBody>
            {ws.canWrite ? <MarketplaceUploader brandId={brand.id} /> : <p className="text-sm text-muted">Your role is read-only, so you can view reports but not upload them.</p>}
          </CardBody>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader title="Uploaded reports" description="The audit uses the newest of each kind. Older sales and returns reports are kept for Marketplace performance and Returns & RTO. Removing a report removes its orders and returns too." />
          <CardBody>
            {uploads.length ? (
              <ul className="divide-y divide-line text-sm">
                {uploads.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-start justify-between gap-2 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="break-all font-medium text-navy-900">{u.file_name}</p>
                      <p className="text-xs text-muted">
                        {MARKETPLACE_LABELS[u.marketplace]} {u.kind} · {formatNumber(u.row_count)} {u.kind === "listings" ? "listings" : u.kind === "returns" ? "return lines" : "SKUs"}
                        {u.period_start && u.period_end ? ` · ${formatDate(u.period_start)} to ${formatDate(u.period_end)}` : ""} · uploaded {formatDateTime(u.created_at)}
                      </p>
                    </div>
                    {ws.canWrite ? <DeleteMarketplaceReportButton id={u.id} fileName={u.file_name} /> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted">Nothing uploaded yet. Try the Steelnest sample files (steelnest-sample-amazon-*.csv and steelnest-sample-flipkart-*.csv).</p>
            )}
          </CardBody>
        </Card>
      </div>

      {leakage ? (
        <Card className="mt-6">
          <CardHeader title="Sales leakage" description="What the uploaded reports show the brand is losing, biggest first" />
          <CardBody>
            <MarketplaceLeakageView leakage={leakage} limit={60} />
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
