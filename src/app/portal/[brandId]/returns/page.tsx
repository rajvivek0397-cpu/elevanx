import type { Metadata } from "next";
import { Undo2 } from "lucide-react";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/alert";
import { ReturnsReportView, ReturnsTables, returnsHeroStats } from "@/components/returns/returns-view";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getSalesSummary } from "@/lib/services/client-portal";
import { getPortalReturnsReport, loadReturnsAnalysis } from "@/lib/services/returns";
import { ratePct } from "@/lib/domain/client-portal";
import { formatDate, formatDateTime, formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Returns & RTO" };

const pct = (v: number | null) => (v === null ? "–" : `${v}%`);

export default async function PortalReturns({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  await requireClientBrand(brandId);
  const supabase = await createClient();
  // RLS limits every read to the brands this client user belongs to.
  const [analysis, report] = await Promise.all([loadReturnsAnalysis(supabase, brandId, null), getPortalReturnsReport(supabase, brandId)]);
  const hasData = Boolean(analysis && (analysis.totals.shipped || analysis.totals.customerReturns || analysis.totals.rto));

  if (analysis && hasData) {
    return (
      <>
        <PageHeader
          eyebrow="Returns & RTO"
          title="Why products come back"
          description="Customer returns (delivered, then sent back) and RTO (never delivered, came back to you) are counted separately, from your marketplace orders and returns reports."
        >
          <HeroStats items={returnsHeroStats(analysis)} />
        </PageHeader>

        <Card className="mb-6">
          <CardHeader
            title="What we recommend"
            description={report ? `From the ElevanX Returns & RTO agent, ${formatDateTime(report.updatedAt)}.` : "Your ElevanX team will add recommendations here soon."}
          />
          {report ? (
            <CardBody>
              <ReturnsReportView report={report.content} />
            </CardBody>
          ) : null}
        </Card>

        <ReturnsTables analysis={analysis} audience="client" />
      </>
    );
  }

  // No order-level returns data yet: show what the sales reports already say.
  const sales = await getSalesSummary(supabase, brandId);
  const c = sales.current;
  const worst = [...sales.topSkus].filter((s) => s.returned > 0).sort((a, b) => b.returned / b.units - a.returned / a.units);
  return (
    <>
      <PageHeader eyebrow="Returns & RTO" title="Returns and cancellations" description="Customer returns and cancelled orders, from the marketplace order reports.">
        <HeroStats
          items={[
            { label: "Return rate", value: sales.dataTo ? pct(ratePct(c.returned, c.units)) : "–" },
            { label: "Units returned", value: sales.dataTo ? formatNumber(c.returned) : "–" },
            { label: "Cancellation rate", value: sales.dataTo ? pct(ratePct(c.cancelled, c.units + c.cancelled)) : "–" },
            { label: "Units cancelled", value: sales.dataTo ? formatNumber(c.cancelled) : "–" },
          ]}
        />
      </PageHeader>

      <Alert className="mb-6">
        Your ElevanX team hasn&apos;t loaded order-level returns yet. Once they upload your orders and returns reports, this page shows customer returns and RTO separately, by product,
        payment method, pincode and courier, with the money they cost and what to fix.
        {sales.dataTo ? ` For now, these figures cover the last 30 days up to ${formatDate(sales.dataTo)}.` : ""}
      </Alert>

      {sales.dataTo ? (
        <Card>
          <CardHeader title="Best sellers with returns" description="Among your top 10 SKUs, highest return rate first." />
          {worst.length ? (
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                {worst.map((s) => (
                  <tr key={s.sku}>
                    <td className="px-5 py-2.5 font-mono text-xs">{s.sku}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{formatNumber(s.returned)} returned</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{pct(ratePct(s.returned, s.units))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <CardBody className="text-center text-sm text-muted">No returns among your best sellers.</CardBody>
          )}
        </Card>
      ) : (
        <Card>
          <CardBody className="py-12 text-center text-sm text-muted">
            <Undo2 className="mx-auto mb-2 size-6" aria-hidden />
            No order reports loaded yet.
          </CardBody>
        </Card>
      )}
    </>
  );
}
