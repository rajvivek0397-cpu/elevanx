import type { Metadata } from "next";
import Link from "next/link";
import { Building2, FileSpreadsheet, ListChecks, Sparkles, Upload } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadDataButton } from "@/components/uploads/upload-data-button";
import { PageHeader } from "@/components/ui/page-header";
import { RunStatusBadge, ScorePill } from "@/components/intelligence/score";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listBrandOptions } from "@/lib/services/brands";
import { listIntelligenceRuns } from "@/lib/services/product-intelligence";
import { formatDateTime, formatNumber } from "@/lib/domain/format";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Product intelligence" };

const STEPS = [
  { icon: Upload, title: "Upload the SKU sheet", text: "Excel or CSV product master, 100 to 250 SKUs is typical." },
  { icon: ListChecks, title: "Rule checks run instantly", text: "Missing attributes, title, content, image, price, HSN, GST and barcode checks." },
  { icon: Sparkles, title: "AI categorises and advises", text: "Claude maps marketplace categories and finds the biggest opportunities." },
  { icon: FileSpreadsheet, title: "Results saved per brand", text: "Each analysis is kept, so you can compare after the brand fixes its data." },
];

export default async function IntelligencePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const brandFilter = typeof sp.brand === "string" && uuidSchema.safeParse(sp.brand).success ? sp.brand : undefined;
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const [runs, brands] = await Promise.all([listIntelligenceRuns(supabase, ws, { brandId: brandFilter }), listBrandOptions(supabase, ws)]);
  const brandName = brandFilter ? brands.find((b) => b.id === brandFilter)?.name : undefined;

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Product intelligence"
        description="Upload a brand's SKU sheet to find missing details, listing problems and the biggest opportunities across its catalogue."
        actions={
          <>
            <UploadDataButton agent="intelligence" brandId={brandFilter || undefined} />
            {ws.canWrite && brands.length ? (
              <ButtonLink href={brandFilter ? `/intelligence/new?brand=${brandFilter}` : "/intelligence/new"}>
                <Upload className="size-4" aria-hidden /> New analysis
              </ButtonLink>
            ) : null}
          </>
        }
      />

      <ol className="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <li key={title} className="relative rounded-2xl border border-line/80 bg-surface p-5 shadow-card">
            <div className="flex items-center justify-between">
              <span className="flex size-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="font-display text-sm font-extrabold text-navy-900/15">0{i + 1}</span>
            </div>
            <p className="mt-4 font-display text-sm font-bold text-navy-900">{title}</p>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </li>
        ))}
      </ol>

      <Card>
        <CardHeader
          title={brandName ? `Analyses for ${brandName}` : "All analyses"}
          description="Newest first"
          action={
            brandFilter ? (
              <Link href="/intelligence" className="text-sm font-medium text-brand-600 hover:text-brand-700">
                Show all brands
              </Link>
            ) : null
          }
        />
        {runs.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">File</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">SKUs</th>
                  <th scope="col" className="px-6 py-3 font-medium">Readiness</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">Ready to list</th>
                  <th scope="col" className="px-6 py-3 font-medium">Status</th>
                  <th scope="col" className="px-6 py-3 font-medium">Run</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {runs.map((r) => (
                  <tr key={r.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3 font-medium">
                      <Link href={`/intelligence?brand=${r.brand_id}`} className="hover:text-brand-600">
                        {r.brands?.name ?? "—"}
                      </Link>
                    </td>
                    <td className="max-w-[240px] truncate px-6 py-3">
                      <Link href={`/intelligence/${r.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {r.file_name}
                      </Link>
                    </td>
                    <td className="px-6 py-3 text-right tabular-nums">{formatNumber(r.sku_count)}</td>
                    <td className="px-6 py-3">
                      <ScorePill score={r.averageReadiness} />
                    </td>
                    <td className="px-6 py-3 text-right tabular-nums">{r.readyToList === null ? "—" : formatNumber(r.readyToList)}</td>
                    <td className="px-6 py-3">
                      <RunStatusBadge status={r.status} />
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{formatDateTime(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : brands.length ? (
          <EmptyState
            icon={FileSpreadsheet}
            title="No analyses yet"
            description="Upload a brand's SKU sheet to see what's missing and where the opportunities are."
            action={ws.canWrite ? <ButtonLink href="/intelligence/new">New analysis</ButtonLink> : undefined}
          />
        ) : (
          <EmptyState icon={Building2} title="Add a brand first" description="Each analysis belongs to a brand." action={<ButtonLink href="/brands/new">Add brand</ButtonLink>} />
        )}
      </Card>
    </>
  );
}
