import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, FileSearch, FileSpreadsheet, PenLine, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadDataButton } from "@/components/uploads/upload-data-button";
import { PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listListingRuns } from "@/lib/services/listing-content";
import { formatDateTime, formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Listings & content" };

const STEPS = [
  { icon: FileSearch, title: "Start from a product analysis", text: "The agent writes only from the facts in the brand's analysed SKU sheet." },
  { icon: Sparkles, title: "AI writes the listing", text: "Amazon and Flipkart titles, 5 bullets, description, backend keywords and an A+ brief." },
  { icon: PenLine, title: "Your team reviews", text: "Edit anything, check flagged numbers and claims, then approve SKU by SKU." },
  { icon: FileSpreadsheet, title: "Export approved content", text: "Download a CSV of approved listings. Nothing is sent to a marketplace automatically." },
];

export default async function ListingsPage() {
  const ws = await requireWorkspace();
  const runs = await listListingRuns(await createClient(), ws);

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Listings & content"
        description="Marketplace-ready titles, bullet points, descriptions, keywords and A+ briefs for every SKU, written by AI and approved by your team."
        actions={<UploadDataButton agent="listings" />}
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
        <CardHeader title="Choose a product analysis" description="Each analysed SKU sheet has its own listings. Newest first." />
        {runs.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">File</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">SKUs</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">Written</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">Approved</th>
                  <th scope="col" className="px-6 py-3 font-medium">Analysed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {runs.map((r) => (
                  <tr key={r.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3 font-medium">{r.brands?.name ?? "—"}</td>
                    <td className="max-w-[260px] truncate px-6 py-3">
                      <Link href={`/listings/${r.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {r.file_name}
                      </Link>
                    </td>
                    <td className="px-6 py-3 text-right tabular-nums">{formatNumber(r.sku_count)}</td>
                    <td className="px-6 py-3 text-right tabular-nums">{formatNumber(r.written)}</td>
                    <td className="px-6 py-3 text-right tabular-nums">
                      {r.approved ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                          <CheckCircle2 className="size-3.5" aria-hidden /> {formatNumber(r.approved)}
                        </span>
                      ) : (
                        "0"
                      )}
                    </td>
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
            description="The listing agent writes from the product details in a Product intelligence analysis."
            action={<ButtonLink href="/intelligence/new">New analysis</ButtonLink>}
          />
        )}
      </Card>
    </>
  );
}
