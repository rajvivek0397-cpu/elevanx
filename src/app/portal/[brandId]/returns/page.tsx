import type { Metadata } from "next";
import { Undo2 } from "lucide-react";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/alert";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getSalesSummary } from "@/lib/services/client-portal";
import { ratePct } from "@/lib/domain/client-portal";
import { formatDate, formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Returns & RTO" };

const MARKET: Record<string, string> = { amazon: "Amazon", flipkart: "Flipkart" };
const pct = (v: number | null) => (v === null ? "–" : `${v}%`);

export default async function PortalReturns({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  await requireClientBrand(brandId);
  const sales = await getSalesSummary(await createClient(), brandId);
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
        <strong>Coming soon:</strong> full returns and RTO (return to origin) tracking, with return reasons, courier RTO and refund amounts per order. For now this page shows the
        returns and cancellations found in your order reports{sales.dataTo ? `, last 30 days up to ${formatDate(sales.dataTo)}` : ""}.
      </Alert>

      {sales.dataTo ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="By marketplace" />
            <table className="w-full text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3">Marketplace</th>
                  <th className="px-5 py-3 text-right">Returned</th>
                  <th className="px-5 py-3 text-right">Return rate</th>
                  <th className="px-5 py-3 text-right">Cancelled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {sales.byMarketplace.map((m) => (
                  <tr key={m.marketplace}>
                    <td className="px-5 py-3 font-medium">{MARKET[m.marketplace] ?? m.marketplace}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatNumber(m.current.returned)}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{pct(ratePct(m.current.returned, m.current.units))}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatNumber(m.current.cancelled)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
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
        </div>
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
