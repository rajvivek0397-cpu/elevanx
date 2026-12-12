import type { Metadata } from "next";
import Link from "next/link";
import { Building2, ClipboardList, FileSpreadsheet, Globe, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadDataButton } from "@/components/uploads/upload-data-button";
import { PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listResearchBrands } from "@/lib/services/market-research";
import { researchMarketplaceLabel } from "@/lib/domain/market-research";
import { formatDateTime } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Market research" };

const STEPS = [
  { icon: ClipboardList, title: "Fill in the brief", text: "Product focus, target marketplaces (Amazon, Flipkart, Myntra, Nykaa, Meesho, quick commerce...), price range and known competitors." },
  { icon: FileSpreadsheet, title: "Add data (optional)", text: "Upload competitor listing exports and search term reports. Catalogue prices, competitor prices and ad search terms already in ElevanX are used too." },
  { icon: Globe, title: "Web research (optional)", text: "Claude searches the web for the category and lists every page it used, with links." },
  { icon: Sparkles, title: "Get the research", text: "Category landscape, competitor shortlist and opportunity notes, each marked as from your data, from the web, or an AI estimate." },
];

export default async function ResearchPage() {
  const ws = await requireWorkspace();
  const brands = await listResearchBrands(await createClient(), ws);

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Market research"
        description="Category demand and competing listings for a brand's target marketplaces: landscape summary, competitor shortlist and opportunity notes."
        actions={<UploadDataButton agent="research" />}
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
        <CardHeader title="Choose a brand" description="No seller account or marketplace API is connected: the research uses your brief, the files you upload, ElevanX data and (if you allow it) the web." />
        {brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">Target marketplaces</th>
                  <th scope="col" className="px-6 py-3 font-medium">Files</th>
                  <th scope="col" className="px-6 py-3 font-medium">Research</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {brands.map((b) => (
                  <tr key={b.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3">
                      <Link href={`/research/${b.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted">{b.category}</span>
                    </td>
                    <td className="px-6 py-3 text-muted">{b.marketplaces ? b.marketplaces.map(researchMarketplaceLabel).join(", ") : "No brief yet"}</td>
                    <td className="px-6 py-3 text-muted">
                      {b.competitorFiles || b.keywordFiles ? `${b.competitorFiles} competitor · ${b.keywordFiles} search term` : "None"}
                    </td>
                    <td className="px-6 py-3">
                      {b.reportAt ? (
                        <Badge tone="green">
                          Written {formatDateTime(b.reportAt)}
                          {b.webResearch ? " · with web" : ""}
                        </Badge>
                      ) : (
                        <span className="text-muted">Not yet</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Building2} title="Add a brand first" description="Research is done per brand." action={<ButtonLink href="/brands/new">New brand</ButtonLink>} />
        )}
      </Card>
    </>
  );
}
