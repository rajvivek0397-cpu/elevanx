import type { Metadata } from "next";
import Link from "next/link";
import { Building2, FileSpreadsheet, HeartPulse, Sparkles, TrendingUp } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadDataButton } from "@/components/uploads/upload-data-button";
import { PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listPerformanceBrands } from "@/lib/services/marketplace-performance";
import { MARKETPLACE_LABELS, type Marketplace } from "@/lib/domain/marketplace-report";
import { formatDate, formatDateTime } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Marketplace performance" };

const STEPS = [
  {
    icon: FileSpreadsheet,
    title: "Upload sales reports",
    text: "Amazon orders and Business Reports, Flipkart orders or sales reports, under Brand audits → Marketplace reports. Keep adding them each month.",
  },
  { icon: TrendingUp, title: "See the trends", text: "Sales this month against last month, weekly sales, sessions, conversion, buy box, cancellations and returns, per marketplace and SKU." },
  { icon: HeartPulse, title: "Track account health", text: "Type in ratings, order defect, cancellation and late dispatch rates from Seller Central or Seller Hub." },
  { icon: Sparkles, title: "Get the report", text: "Claude reads the numbers and writes the performance review with this week's actions." },
];

export default async function PerformancePage() {
  const ws = await requireWorkspace();
  const brands = await listPerformanceBrands(await createClient(), ws);

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Marketplace performance"
        description="How each brand is selling on Amazon and Flipkart over time: sales trends, traffic and conversion, buy box, cancellations, returns, ratings and account health."
        actions={<UploadDataButton agent="performance" />}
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
        <CardHeader title="Choose a brand" description="No seller account is connected: everything comes from reports you upload and checks you type in." />
        {brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">Sales reports</th>
                  <th scope="col" className="px-6 py-3 font-medium">Data up to</th>
                  <th scope="col" className="px-6 py-3 font-medium">Last health check</th>
                  <th scope="col" className="px-6 py-3 font-medium">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {brands.map((b) => (
                  <tr key={b.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3">
                      <Link href={`/performance/${b.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted">{b.category}</span>
                    </td>
                    <td className="px-6 py-3 text-muted">
                      {b.salesReports
                        ? `${b.salesReports} · ${b.marketplaces.map((m) => MARKETPLACE_LABELS[m as Marketplace] ?? m).join(", ")}${b.orderLevel ? "" : " · no order dates yet"}`
                        : "None yet"}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{b.dataTo ? formatDate(b.dataTo) : "—"}</td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{b.lastHealthCheck ? formatDate(b.lastHealthCheck) : "Not yet"}</td>
                    <td className="px-6 py-3">{b.reportAt ? <Badge tone="green">Written {formatDateTime(b.reportAt)}</Badge> : <span className="text-muted">Not yet</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Building2} title="Add a brand first" description="Performance is tracked per brand." action={<ButtonLink href="/brands/new">New brand</ButtonLink>} />
        )}
      </Card>
    </>
  );
}
