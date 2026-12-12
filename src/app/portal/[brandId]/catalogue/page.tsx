import type { Metadata } from "next";
import { Package } from "lucide-react";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ScorePill } from "@/components/intelligence/score";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getCatalogue } from "@/lib/services/client-portal";
import { formatDate, formatINR, formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Catalogue & listings" };

const LISTING = {
  approved: { label: "Optimised", tone: "green" },
  draft: { label: "In progress", tone: "blue" },
  not_started: { label: "Not started", tone: "neutral" },
} as const;

export default async function PortalCatalogue({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  await requireClientBrand(brandId);
  const { products, progress, avgReadiness, lastCheck } = await getCatalogue(await createClient(), brandId);

  return (
    <>
      <PageHeader
        eyebrow="Product catalogue"
        title="Catalogue & listing progress"
        description="Every SKU, how ready its marketplace listing is, and whether new listing content has been written and approved."
      >
        <HeroStats
          items={[
            { label: "SKUs", value: formatNumber(products.length) },
            { label: "Listings optimised", value: `${progress.approved} of ${progress.total}` },
            { label: "In progress", value: formatNumber(progress.draft) },
            { label: "Avg readiness", value: avgReadiness === null ? "–" : `${avgReadiness}/100` },
          ]}
        />
      </PageHeader>

      <Card>
        <CardHeader
          title="SKUs"
          description={lastCheck ? `Readiness from the catalogue check of ${formatDate(lastCheck.created_at)} (${lastCheck.file_name}).` : "Readiness scores appear after the first catalogue check."}
        />
        {products.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-canvas/60 text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3 font-semibold">SKU</th>
                  <th className="px-5 py-3 font-semibold">Product</th>
                  <th className="px-5 py-3 text-right font-semibold">MRP</th>
                  <th className="px-5 py-3 text-right font-semibold">Selling price</th>
                  <th className="px-5 py-3 font-semibold">Readiness</th>
                  <th className="px-5 py-3 font-semibold">Listing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap px-5 py-3 font-mono text-xs">{p.sku}</td>
                    <td className="px-5 py-3">
                      <span className="font-medium text-navy-900">{p.name}</span>
                      {p.missing.length ? <span className="mt-0.5 block text-xs text-muted">Missing: {p.missing.slice(0, 4).join(", ")}</span> : null}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums">{p.mrp === null ? "–" : formatINR(p.mrp)}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{p.sellingPrice === null ? "–" : formatINR(p.sellingPrice)}</td>
                    <td className="px-5 py-3">{p.readiness === null ? <span className="text-muted">–</span> : <ScorePill score={p.readiness} />}</td>
                    <td className="px-5 py-3">
                      <Badge tone={LISTING[p.listing].tone}>{LISTING[p.listing].label}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Package} title="No products yet" description="Your catalogue appears here once your SKU master sheet is loaded. You can upload it under Documents." />
        )}
      </Card>
    </>
  );
}
