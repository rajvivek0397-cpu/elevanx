import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Building2, FileSpreadsheet, IndianRupee, ScanSearch, Store, Upload } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadDataButton } from "@/components/uploads/upload-data-button";
import { PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listMarketplaceBrands } from "@/lib/services/marketplace-reports";
import { formatDateTime } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Marketplace reports" };

const STEPS = [
  { icon: Store, title: "Download from the seller hub", text: "Amazon All Listings and Business Reports, Flipkart listings and sales or orders reports, as Excel, CSV or .txt." },
  { icon: FileSpreadsheet, title: "Upload them here", text: "Pick the brand and upload. ElevanX recognises the report and shows what it found before saving." },
  { icon: IndianRupee, title: "See leakage in rupees", text: "Suppressed and out of stock listings, lost buy box and prices below your price list, valued from your own sales." },
  { icon: ScanSearch, title: "Run the audit", text: "The Brand Health Audit uses these figures in its sales leakage and marketplace readiness sections." },
];

const REPORT_LABEL: Record<string, string> = {
  "amazon:listings": "Amazon listings",
  "amazon:sales": "Amazon sales",
  "flipkart:listings": "Flipkart listings",
  "flipkart:sales": "Flipkart sales",
  "amazon:returns": "Amazon returns",
  "flipkart:returns": "Flipkart returns",
};

export default async function MarketplaceReportsPage() {
  const ws = await requireWorkspace();
  const brands = await listMarketplaceBrands(await createClient(), ws);

  return (
    <>
      <Link href="/audits" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Brand audits
      </Link>
      <PageHeader
        eyebrow="Brand health"
        title="Marketplace reports"
        description="Upload a brand's Amazon and Flipkart seller reports so the Brand Health Audit can check its real listings and put a rupee figure on lost sales. No marketplace account is connected: everything comes from files you upload."
        actions={<UploadDataButton agent="audits" />}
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
        <CardHeader title="Choose a brand to upload for" description="Click Upload reports next to the brand. Reports are kept per brand, and the newest report of each kind replaces the older one." />
        {brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">Reports uploaded</th>
                  <th scope="col" className="px-6 py-3 font-medium">Last upload</th>
                  <th scope="col" className="px-6 py-3 font-medium">
                    <span className="sr-only">Upload</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {brands.map((b) => (
                  <tr key={b.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3">
                      <Link href={`/audits/marketplace/${b.id}#upload`} className="font-medium text-brand-600 hover:text-brand-700">
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted">{b.category}</span>
                    </td>
                    <td className="px-6 py-3">
                      {b.reports.length ? (
                        <span className="flex flex-wrap gap-1.5">
                          {b.reports.map((r) => (
                            <Badge key={r} tone="green">
                              {REPORT_LABEL[r] ?? r}
                            </Badge>
                          ))}
                        </span>
                      ) : (
                        <span className="text-muted">None yet</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{b.lastUpload ? formatDateTime(b.lastUpload) : "—"}</td>
                    <td className="px-6 py-3 text-right">
                      <ButtonLink href={`/audits/marketplace/${b.id}#upload`} size="sm">
                        <Upload className="size-4" aria-hidden /> Upload reports
                      </ButtonLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Building2} title="Add a brand first" description="Marketplace reports are kept per brand." action={<ButtonLink href="/brands/new">New brand</ButtonLink>} />
        )}
      </Card>
    </>
  );
}
