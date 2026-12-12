import type { Metadata } from "next";
import Link from "next/link";
import { Bell, Building2, FileSpreadsheet, PackageSearch, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadDataButton } from "@/components/uploads/upload-data-button";
import { PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listInventoryBrands } from "@/lib/services/inventory";
import { formatDateTime } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Inventory & warehouse" };

const STEPS = [
  { icon: FileSpreadsheet, title: "Upload stock reports", text: "Amazon FBA inventory or age reports, Flipkart stock and your own warehouse sheet, as Excel or CSV." },
  { icon: PackageSearch, title: "Upload sales history", text: "Orders or daily sales per SKU from Amazon, Flipkart and your website. Used for the demand forecast." },
  { icon: Bell, title: "See alerts and plans", text: "Days of cover, stock-out alerts, reorder quantities, what to send to FBA, ageing and count mismatches, all in plain code." },
  { icon: Sparkles, title: "Get the report", text: "Claude reads the numbers and writes a short summary with the actions for this week." },
];

export default async function InventoryPage() {
  const ws = await requireWorkspace();
  const brands = await listInventoryBrands(await createClient(), ws);

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Inventory & warehouse"
        description="Stock at Amazon FBA, Flipkart and your own warehouse, stock ageing, days of cover, reorder recommendations, stock-out alerts, a simple demand forecast and warehouse reconciliation, from the reports you upload."
        actions={<UploadDataButton agent="inventory" />}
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
        <CardHeader title="Choose a brand" description="Stock and sales are kept per brand. No marketplace account is connected: everything comes from files you upload." />
        {brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">Last stock report</th>
                  <th scope="col" className="px-6 py-3 font-medium">Last sales upload</th>
                  <th scope="col" className="px-6 py-3 font-medium">Report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {brands.map((b) => (
                  <tr key={b.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3">
                      <Link href={`/inventory/${b.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted">{b.category}</span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{b.stockAt ? formatDateTime(b.stockAt) : "Not yet"}</td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{b.salesAt ? formatDateTime(b.salesAt) : "Not yet"}</td>
                    <td className="px-6 py-3">{b.reportAt ? <Badge tone="green">Written {formatDateTime(b.reportAt)}</Badge> : <span className="text-muted">Not yet</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Building2} title="Add a brand first" description="Inventory is tracked per brand." action={<ButtonLink href="/brands/new">New brand</ButtonLink>} />
        )}
      </Card>
    </>
  );
}
