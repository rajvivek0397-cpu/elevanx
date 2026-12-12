import type { Metadata } from "next";
import Link from "next/link";
import { Building2, FileSpreadsheet, Gauge, SearchX, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadDataButton } from "@/components/uploads/upload-data-button";
import { PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listAdsBrands } from "@/lib/services/ads";
import { ADS_MARKETPLACE_LABELS, type AdsMarketplace } from "@/lib/domain/ads";
import { formatDateTime } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Ads & performance" };

const STEPS = [
  { icon: FileSpreadsheet, title: "Upload ad reports", text: "Amazon Sponsored Products and Flipkart Ads campaign, product and search term reports, as Excel or CSV." },
  { icon: Gauge, title: "See ACoS, ROAS and TACoS", text: "Per marketplace, campaign and SKU. Add a total sales file for TACoS. All worked out in plain code." },
  { icon: SearchX, title: "Find wasted spend", text: "Search terms to add as negatives, bids to lower, and winners to scale or add as exact keywords." },
  { icon: Sparkles, title: "Get recommendations", text: "Claude reads the numbers and writes the actions and budget plan for this week." },
];

export default async function AdsPage() {
  const ws = await requireWorkspace();
  const brands = await listAdsBrands(await createClient(), ws);

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Ads & performance"
        description="Spend, ad sales, ACoS, ROAS and TACoS per campaign and SKU, wasted spend, and search terms to negate or scale, from the Amazon and Flipkart ad reports you upload."
        actions={<UploadDataButton agent="ads" />}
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
        <CardHeader title="Choose a brand" description="Ad reports are kept per brand. No ad account is connected: everything comes from files you upload." />
        {brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">Ad reports</th>
                  <th scope="col" className="px-6 py-3 font-medium">Last upload</th>
                  <th scope="col" className="px-6 py-3 font-medium">Recommendations</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {brands.map((b) => (
                  <tr key={b.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3">
                      <Link href={`/ads/${b.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted">{b.category}</span>
                    </td>
                    <td className="px-6 py-3 text-muted">
                      {b.files ? `${b.files} file${b.files === 1 ? "" : "s"} · ${b.marketplaces.map((m) => ADS_MARKETPLACE_LABELS[m as AdsMarketplace] ?? m).join(", ")}` : "None yet"}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{b.uploadedAt ? formatDateTime(b.uploadedAt) : "Not yet"}</td>
                    <td className="px-6 py-3">{b.reportAt ? <Badge tone="green">Written {formatDateTime(b.reportAt)}</Badge> : <span className="text-muted">Not yet</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Building2} title="Add a brand first" description="Ads are tracked per brand." action={<ButtonLink href="/brands/new">New brand</ButtonLink>} />
        )}
      </Card>
    </>
  );
}
