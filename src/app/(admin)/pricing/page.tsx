import type { Metadata } from "next";
import Link from "next/link";
import { Calculator, FileSearch, IndianRupee, Settings2, Sparkles, Users } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadDataButton } from "@/components/uploads/upload-data-button";
import { PageHeader } from "@/components/ui/page-header";
import { RatesNote } from "@/components/pricing/rates-note";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getPricingSettings, listPricingRuns } from "@/lib/services/pricing";
import { formatDateTime, formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Pricing & market" };

const STEPS = [
  { icon: Settings2, title: "Check the fee tables", text: "Amazon and Flipkart commission, fixed, collection and shipping fees. Defaults are marked as assumed until you check them." },
  { icon: IndianRupee, title: "Add costs", text: "Unit, packaging and other costs per SKU, typed in or uploaded from a sheet." },
  { icon: Users, title: "Add competitor prices", text: "Typed in or uploaded from a CSV by your team. Nothing is scraped from marketplaces." },
  { icon: Sparkles, title: "Get the report", text: "Margins and recommended prices are worked out in plain code; Claude writes the positioning report." },
];

export default async function PricingPage() {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const [runs, { settings }] = await Promise.all([listPricingRuns(supabase, ws), getPricingSettings(supabase, ws)]);

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Pricing & market intelligence"
        description="Profit and margin per SKU after Amazon and Flipkart fees and GST, a recommended selling price, competitor price comparison and a competitive positioning report."
        actions={
          <>
            <UploadDataButton agent="pricing" />
            <ButtonLink href="/pricing/fees" variant="secondary">
              <Calculator className="size-4" aria-hidden /> Fee tables
            </ButtonLink>
          </>
        }
      />

      <RatesNote settings={settings} />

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
        <CardHeader title="Choose a product analysis" description="Pricing works on the SKUs of an analysed SKU sheet. Costs and competitor prices are kept per brand and SKU, so they carry over to newer sheets." />
        {runs.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">File</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">SKUs</th>
                  <th scope="col" className="px-6 py-3 font-medium">Report</th>
                  <th scope="col" className="px-6 py-3 font-medium">Analysed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {runs.map((r) => (
                  <tr key={r.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3 font-medium">{r.brands?.name ?? "—"}</td>
                    <td className="max-w-[260px] truncate px-6 py-3">
                      <Link href={`/pricing/${r.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {r.file_name}
                      </Link>
                    </td>
                    <td className="px-6 py-3 text-right tabular-nums">{formatNumber(r.sku_count)}</td>
                    <td className="px-6 py-3">{r.reportAt ? <Badge tone="green">Written {formatDateTime(r.reportAt)}</Badge> : <span className="text-muted">Not yet</span>}</td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{formatDateTime(r.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={FileSearch}
            title="Analyse a SKU sheet first"
            description="Pricing uses the prices, GST rates, weights and sizes from a Product intelligence analysis."
            action={<ButtonLink href="/intelligence/new">New analysis</ButtonLink>}
          />
        )}
      </Card>
    </>
  );
}
