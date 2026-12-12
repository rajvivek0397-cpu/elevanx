import type { Metadata } from "next";
import Link from "next/link";
import { Building2, FileSpreadsheet, Share2, Upload } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listDataUploadBrands } from "@/lib/services/data-uploads";
import { AGENT_LABELS, isAgentKey } from "@/lib/domain/data-uploads";
import { formatDate } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Data uploads" };

const STEPS = [
  { icon: Building2, title: "Pick the brand", text: "Every file belongs to one brand. Choose it below to see everything that brand has uploaded and what is still missing." },
  { icon: Upload, title: "Upload each file once", text: "Each row has an Upload button that opens the one page where that file goes. There is no need to upload the same report on every agent." },
  { icon: Share2, title: "Every agent reads it", text: "Marketplace reports feed the audit, Marketplace performance and Returns & RTO together. The SKU sheet feeds listings, pricing and creatives." },
];

export default async function DataUploadsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const agent = isAgentKey(sp.agent) ? sp.agent : null;
  const ws = await requireWorkspace();
  const brands = await listDataUploadBrands(await createClient(), ws);
  const suffix = agent ? `?agent=${agent}` : "";

  return (
    <>
      <PageHeader
        eyebrow="Data"
        title="Data uploads"
        description={
          agent
            ? `Choose a brand to see the files ${AGENT_LABELS[agent]} needs and upload them. Each file is uploaded once and shared with every agent that uses it.`
            : "One place to see every file ElevanX uses for a brand, which agents read it, and where to upload it. Each file is uploaded once and shared with every agent that uses it."
        }
      />

      <ol className="mb-8 grid gap-3 sm:grid-cols-3">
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
        <CardHeader title="Choose a brand" description="Click Upload files next to the brand to see each file and its Upload button. Ready counts the files every brand needs; optional files (competitor prices, research files, catalogue) are left out." />
        {brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">Files ready</th>
                  <th scope="col" className="px-6 py-3 font-medium">Still missing</th>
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
                      <Link href={`/uploads/${b.id}${suffix}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted">{b.category}</span>
                    </td>
                    <td className="px-6 py-3">
                      <Badge tone={b.ready === b.total ? "green" : b.ready ? "amber" : "neutral"}>
                        {b.ready} of {b.total}
                      </Badge>
                    </td>
                    <td className="px-6 py-3 text-muted">{b.missing.length ? b.missing.join(", ") : "Nothing"}</td>
                    <td className="px-6 py-3 text-muted">{b.lastAt ? formatDate(b.lastAt) : "Never"}</td>
                    <td className="px-6 py-3 text-right">
                      <ButtonLink href={`/uploads/${b.id}${suffix}`} size="sm" className="whitespace-nowrap">
                        <Upload className="size-4" aria-hidden /> Upload files
                      </ButtonLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={FileSpreadsheet} title="Add a brand first" description="Files are uploaded per brand." action={<ButtonLink href="/brands/new">New brand</ButtonLink>} />
        )}
      </Card>
    </>
  );
}
