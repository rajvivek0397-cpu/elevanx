import type { Metadata } from "next";
import { BarChart3 } from "lucide-react";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SalesTrendChart } from "@/components/performance/trend-chart";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getAiReports, getHealthChecks, getSalesSummary } from "@/lib/services/client-portal";
import { ratePct } from "@/lib/domain/client-portal";
import { formatDate, formatINR, formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Sales & performance" };

const MARKET: Record<string, string> = { amazon: "Amazon", flipkart: "Flipkart" };
const pct = (v: number | null) => (v === null ? "–" : `${v}%`);

export default async function PortalPerformance({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  await requireClientBrand(brandId);
  const supabase = await createClient();
  const [sales, checks, reports] = await Promise.all([getSalesSummary(supabase, brandId), getHealthChecks(supabase, brandId), getAiReports(supabase, brandId)]);
  const avgPrice = sales.current.units ? sales.current.revenue / sales.current.units : null;
  const perf = reports.performance?.report;
  const pricing = reports.pricing?.report;

  return (
    <>
      <PageHeader
        eyebrow="Marketplace performance"
        title="Sales & profitability"
        description={sales.dataTo ? `Last 30 days up to ${formatDate(sales.dataTo)}, compared with the 30 days before.` : "Sales appear here once your marketplace reports are loaded."}
      >
        <HeroStats
          items={[
            { label: "Revenue", value: sales.dataTo ? formatINR(sales.current.revenue) : "–" },
            { label: "Change", value: sales.revenueChangePct === null ? "–" : `${sales.revenueChangePct > 0 ? "+" : ""}${sales.revenueChangePct}%` },
            { label: "Units", value: sales.dataTo ? formatNumber(sales.current.units) : "–" },
            { label: "Avg selling price", value: avgPrice === null ? "–" : formatINR(Math.round(avgPrice)) },
          ]}
        />
      </PageHeader>

      {!sales.dataTo ? (
        <Card>
          <EmptyState icon={BarChart3} title="No sales data yet" description="Upload your Amazon or Flipkart order reports under Documents, or ask your account manager to load them." />
        </Card>
      ) : (
        <div className="space-y-6">
          {perf?.headline ? (
            <Card>
              <CardBody>
                <p className="eyebrow text-brand-600">AI summary</p>
                <p className="mt-1 font-display text-lg font-bold text-navy-900">{perf.headline}</p>
                {Array.isArray(perf.summary) && perf.summary.length ? (
                  <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-navy-800">
                    {perf.summary.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                ) : null}
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="Weekly sales" description="All marketplaces together." />
            <CardBody>
              <SalesTrendChart title="Weekly sales" data={sales.weekly.map((w) => ({ label: formatDate(w.weekStart), revenue: w.revenue, units: w.units, partial: false }))} />
            </CardBody>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="By marketplace" />
              <table className="w-full text-sm">
                <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-5 py-3">Marketplace</th>
                    <th className="px-5 py-3 text-right">Revenue</th>
                    <th className="px-5 py-3 text-right">Before</th>
                    <th className="px-5 py-3 text-right">Units</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {sales.byMarketplace.map((m) => (
                    <tr key={m.marketplace}>
                      <td className="px-5 py-3 font-medium">{MARKET[m.marketplace] ?? m.marketplace}</td>
                      <td className="px-5 py-3 text-right tabular-nums">{formatINR(m.current.revenue)}</td>
                      <td className="px-5 py-3 text-right tabular-nums text-muted">{formatINR(m.previous.revenue)}</td>
                      <td className="px-5 py-3 text-right tabular-nums">{formatNumber(m.current.units)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
            <Card>
              <CardHeader title="Best sellers" description="Top 10 SKUs by revenue, last 30 days." />
              <table className="w-full text-sm">
                <tbody className="divide-y divide-line">
                  {sales.topSkus.map((s) => (
                    <tr key={s.sku}>
                      <td className="px-5 py-2.5 font-mono text-xs">{s.sku}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums">{formatINR(s.revenue)}</td>
                      <td className="px-5 py-2.5 text-right tabular-nums text-muted">{formatNumber(s.units)} units</td>
                      <td className="px-5 py-2.5 text-right text-xs text-muted">{pct(ratePct(s.returned, s.units))} returned</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </div>

          <Card>
            <CardHeader title="Profitability" description="From the latest pricing review by your account team." />
            <CardBody className="space-y-3 text-sm">
              {pricing?.headline ? (
                <>
                  <p className="font-semibold text-navy-900">{pricing.headline}</p>
                  {pricing.positioning?.explanation ? <p className="text-navy-800">{pricing.positioning.explanation}</p> : null}
                  {Array.isArray(pricing.risks) && pricing.risks.length ? (
                    <ul className="list-disc space-y-1 pl-5 text-navy-800">
                      {pricing.risks.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : (
                <p className="text-muted">Margins per SKU (after marketplace fees and shipping) appear here after the first pricing review.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Account health" description="Seller ratings and account metrics recorded by your account team." />
            {checks.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Marketplace</th>
                      <th className="px-5 py-3 text-right">Seller rating</th>
                      <th className="px-5 py-3 text-right">Order defects</th>
                      <th className="px-5 py-3 text-right">Cancellations</th>
                      <th className="px-5 py-3 text-right">Late dispatch</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {checks.map((c) => (
                      <tr key={c.id}>
                        <td className="px-5 py-2.5">{formatDate(c.checked_on)}</td>
                        <td className="px-5 py-2.5">{MARKET[c.marketplace] ?? c.marketplace}</td>
                        <td className="px-5 py-2.5 text-right tabular-nums">{c.seller_rating ?? "–"}</td>
                        <td className="px-5 py-2.5 text-right tabular-nums">{c.order_defect_pct === null ? "–" : `${c.order_defect_pct}%`}</td>
                        <td className="px-5 py-2.5 text-right tabular-nums">{c.cancellation_pct === null ? "–" : `${c.cancellation_pct}%`}</td>
                        <td className="px-5 py-2.5 text-right tabular-nums">{c.late_dispatch_pct === null ? "–" : `${c.late_dispatch_pct}%`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-6 py-8 text-center text-sm text-muted">No account health check recorded yet.</p>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
