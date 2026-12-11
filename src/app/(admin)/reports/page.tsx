import type { Metadata } from "next";
import Link from "next/link";
import { Building2, Download, FileText, Layers, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listReportCoverage } from "@/lib/services/client-report";

export const metadata: Metadata = { title: "Client reports" };

const STEPS = [
  { icon: Layers, title: "Run the agents", text: "Audits, marketplace reports, product intelligence, pricing, inventory and ads. Each one you run adds a section." },
  { icon: FileText, title: "Open the brand's report", text: "One branded document with the headline numbers and the top priorities from every agent. Areas with no data are left out." },
  { icon: Download, title: "Download the PDF", text: "Download PDF opens the print window. Choose Save as PDF." },
  { icon: Send, title: "Send it", text: "Attach it to your pitch or review email. Check the AI-written parts before sending." },
];

export default async function ClientReportsPage() {
  const ws = await requireWorkspace();
  const brands = await listReportCoverage(await createClient(), ws);

  return (
    <>
      <PageHeader
        eyebrow="Client reports"
        title="Client reports"
        description="A branded growth report for each brand, pulling together the latest audit scores, sales leakage, margins, stock alerts, ad waste and recommendations, ready to send as a PDF."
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
        <CardHeader title="Choose a brand" description="The report always uses each agent's latest results." />
        {brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">Data in the report</th>
                  <th scope="col" className="px-6 py-3">
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {brands.map((b) => (
                  <tr key={b.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3">
                      <Link href={`/brands/${b.id}/report`} className="font-medium text-brand-600 hover:text-brand-700">
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted">{b.category}</span>
                    </td>
                    <td className="px-6 py-3">
                      {b.areas.length ? (
                        <span className="flex flex-wrap gap-1.5">
                          {b.areas.map((a) => (
                            <Badge key={a} tone="green">
                              {a}
                            </Badge>
                          ))}
                        </span>
                      ) : (
                        <span className="text-muted">No agent results yet</span>
                      )}
                    </td>
                    <td className="px-6 py-3 text-right">
                      <ButtonLink href={`/brands/${b.id}/report`} variant={b.areas.length ? "secondary" : "ghost"} size="sm">
                        <FileText className="size-4" aria-hidden /> Open report
                      </ButtonLink>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={Building2}
            title="No brands yet"
            description="Add a brand and run an agent to build its first report."
            action={
              ws.canWrite ? (
                <ButtonLink href="/brands/new" size="sm">
                  Add a brand
                </ButtonLink>
              ) : null
            }
          />
        )}
      </Card>
    </>
  );
}
