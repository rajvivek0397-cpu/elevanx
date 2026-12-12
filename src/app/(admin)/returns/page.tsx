import type { Metadata } from "next";
import Link from "next/link";
import { Building2, FileSpreadsheet, IndianRupee, PackageX, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadDataButton } from "@/components/uploads/upload-data-button";
import { PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listReturnsBrands } from "@/lib/services/returns";
import { HIGH_CUSTOMER_RETURN_PCT, HIGH_RTO_PCT } from "@/lib/domain/returns";
import { formatDate, formatDateTime, formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Returns & RTO" };

const STEPS = [
  {
    icon: FileSpreadsheet,
    title: "Upload the reports",
    text: "Orders reports (the same ones Marketplace performance uses) and the Amazon and Flipkart returns reports, under Brand audits → Marketplace reports.",
  },
  { icon: PackageX, title: "Returns and RTO apart", text: "Customer returns (delivered, sent back) and RTO (never delivered) are counted separately, by SKU, marketplace, payment, pincode and courier." },
  { icon: IndianRupee, title: "See the money lost", text: "Shipping both ways for every return, plus damaged or defective stock that can't be sold again." },
  { icon: Sparkles, title: "Get the fixes", text: "Claude reads the numbers and writes what to fix: listings, packaging, COD checks, pincodes and couriers." },
];

const pct = (v: number | null, high: number) => (v === null ? <span className="text-muted">—</span> : <span className={v >= high ? "font-semibold text-red-700" : ""}>{v}%</span>);

export default async function ReturnsPage() {
  const ws = await requireWorkspace();
  const brands = await listReturnsBrands(await createClient(), ws);

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Returns & RTO"
        description="Why products come back, which SKUs, marketplaces, pincodes and couriers cause it, and how much money it costs each brand."
        actions={<UploadDataButton agent="returns" />}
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
        <CardHeader title="Choose a brand" description="No seller account is connected: everything comes from reports you upload." />
        {brands === null ? (
          <EmptyState
            icon={PackageX}
            title="Run the Returns & RTO database update"
            description="Run supabase/sql-editor/2026-12-12-returns-rto-4-steps.sql in the Supabase SQL editor, then reload this page."
          />
        ) : brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">Units shipped</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">Customer returns</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">RTO</th>
                  <th scope="col" className="px-6 py-3 font-medium">Reports</th>
                  <th scope="col" className="px-6 py-3 font-medium">Claude report</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {brands.map((b) => (
                  <tr key={b.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3">
                      <Link href={`/returns/${b.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted">{b.category}</span>
                    </td>
                    <td className="px-6 py-3 text-right tabular-nums">
                      {b.shipped ? formatNumber(b.shipped) : "—"}
                      {b.lastOrder ? <span className="block text-xs text-muted">to {formatDate(b.lastOrder)}</span> : null}
                    </td>
                    <td className="px-6 py-3 text-right tabular-nums">
                      {pct(b.customerReturnRatePct, HIGH_CUSTOMER_RETURN_PCT)}
                      <span className="block text-xs text-muted">{formatNumber(b.customerReturns)} units</span>
                    </td>
                    <td className="px-6 py-3 text-right tabular-nums">
                      {pct(b.rtoRatePct, HIGH_RTO_PCT)}
                      <span className="block text-xs text-muted">{formatNumber(b.rto)} units</span>
                    </td>
                    <td className="px-6 py-3 text-muted">
                      {b.salesFiles} sales · {b.returnsFiles} returns
                    </td>
                    <td className="px-6 py-3">{b.reportAt ? <Badge tone="green">Written {formatDateTime(b.reportAt)}</Badge> : <span className="text-muted">Not yet</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Building2} title="Add a brand first" description="Returns are tracked per brand." action={<ButtonLink href="/brands/new">New brand</ButtonLink>} />
        )}
      </Card>
    </>
  );
}
