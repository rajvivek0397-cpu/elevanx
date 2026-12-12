import type { Metadata } from "next";
import { Boxes } from "lucide-react";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getAiReports, getStock, loadDailySales } from "@/lib/services/client-portal";
import { formatDate, formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Inventory & fulfilment" };

const SOURCE: Record<string, string> = { amazon: "Amazon FBA", flipkart: "Flipkart", warehouse: "Own warehouse", website: "Website", other: "Other", mixed: "Mixed" };

function cover(days: number | null, available: number) {
  if (available <= 0) return <Badge tone="red">Out of stock</Badge>;
  if (days === null) return <span className="text-muted">No recent sales</span>;
  if (days < 15) return <Badge tone="amber">{days} days</Badge>;
  return <span className="tabular-nums">{days} days</span>;
}

export default async function PortalInventory({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  await requireClientBrand(brandId);
  const supabase = await createClient();
  const [daily, reports] = await Promise.all([loadDailySales(supabase, brandId), getAiReports(supabase, brandId)]);
  const dataTo = daily.reduce<string | null>((m, l) => (m === null || l.day > m ? l.day : m), null);
  const sold = new Map<string, number>();
  if (dataTo) {
    const from = new Date(`${dataTo}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() - 29);
    const since = from.toISOString().slice(0, 10);
    for (const l of daily) if (l.day >= since) sold.set(l.sku.trim().toUpperCase(), (sold.get(l.sku.trim().toUpperCase()) ?? 0) + l.units);
  }
  const stock = await getStock(supabase, brandId, sold);
  const inv = reports.inventory?.report;

  return (
    <>
      <PageHeader
        eyebrow="Inventory & fulfilment"
        title="Stock across your channels"
        description={stock.asOf ? `Newest stock report from each channel, up to ${formatDate(stock.asOf)}. Days of cover use the last 30 days of sales.` : "Stock appears here once a stock report is loaded."}
      >
        <HeroStats
          items={[
            { label: "Units available", value: stock.asOf ? formatNumber(stock.available) : "–" },
            { label: "Units inbound", value: stock.asOf ? formatNumber(stock.inbound) : "–" },
            { label: "Out of stock SKUs", value: stock.asOf ? formatNumber(stock.outOfStock.length) : "–" },
            { label: "Unsellable units", value: stock.asOf ? formatNumber(stock.unsellable) : "–" },
          ]}
        />
      </PageHeader>

      {inv?.headline ? (
        <Card className="mb-6">
          <CardBody>
            <p className="eyebrow text-brand-600">AI summary</p>
            <p className="mt-1 font-display text-lg font-bold text-navy-900">{inv.headline}</p>
            {inv.reorder_plan ? <p className="mt-2 text-sm text-navy-800">{inv.reorder_plan}</p> : null}
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Stock by SKU" description={stock.sources.length ? `Channels: ${stock.sources.map((s) => SOURCE[s] ?? s).join(", ")}. Lowest cover first.` : undefined} />
        {stock.bySku.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3">SKU</th>
                  <th className="px-5 py-3">Product</th>
                  <th className="px-5 py-3 text-right">Available</th>
                  <th className="px-5 py-3 text-right">Inbound</th>
                  <th className="px-5 py-3 text-right">Unsellable</th>
                  <th className="px-5 py-3">Days of cover</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {stock.bySku.map((s) => (
                  <tr key={s.sku}>
                    <td className="whitespace-nowrap px-5 py-2.5 font-mono text-xs">{s.sku}</td>
                    <td className="px-5 py-2.5">{s.name ?? "–"}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{formatNumber(s.available)}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{formatNumber(s.inbound)}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums">{formatNumber(s.unsellable)}</td>
                    <td className="px-5 py-2.5">{cover(s.daysOfCover, s.available)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Boxes} title="No stock report yet" description="Upload an FBA inventory, Flipkart stock or warehouse stock file under Documents, or ask your account manager." />
        )}
      </Card>
    </>
  );
}
