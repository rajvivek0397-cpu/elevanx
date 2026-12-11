import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { PrintReportButton } from "@/components/audits/print-button";
import { ClientReportDocument } from "@/components/client-report/report-document";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrand } from "@/lib/services/brands";
import { getClientReport } from "@/lib/services/client-report";
import { SECTION_HOW_TO_ADD, SECTION_LABELS, includedSections, missingSections, type ReportSection } from "@/lib/domain/client-report";
import { uuidSchema } from "@/lib/validation/shared";

// The page title becomes the file name when the report is saved as a PDF.
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) return { title: "Client report" };
  const ws = await requireWorkspace();
  const brand = await getBrand(await createClient(), ws, id).catch(() => null);
  return { title: { absolute: brand ? `${brand.name} growth report (ElevanX)` : "Client report" } };
}

export default async function ClientReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ws = await requireWorkspace();
  const data = await getClientReport(await createClient(), ws, id);
  if (!data) notFound();

  const included = includedSections(data);
  const missing = missingSections(data).filter((s) => !data.unavailable.includes(s));
  const linkFor: Record<ReportSection, string> = {
    audit: `/audits?brand=${id}`,
    launch: `/audits?brand=${id}`,
    performance: `/performance/${id}`,
    leakage: `/audits/marketplace/${id}`,
    catalogue: `/intelligence/new?brand=${id}`,
    pricing: data.catalogue ? `/pricing/${data.catalogue.runId}` : "/pricing",
    inventory: `/inventory/${id}`,
    ads: `/ads/${id}`,
    research: `/research/${id}`,
  };

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/brands/${id}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
          <ArrowLeft className="size-4" aria-hidden /> {data.brand.name}
        </Link>
        {included.length ? <PrintReportButton /> : null}
      </div>

      {included.length ? (
        <p className="mb-4 text-xs text-muted print:hidden">
          Download PDF opens the print window: choose <strong>Save as PDF</strong> as the printer. If colours are missing, turn on <strong>Background graphics</strong> under More settings.
        </p>
      ) : null}

      {data.unavailable.length ? (
        <Alert tone="error" className="mb-6 print:hidden">
          Some results could not be loaded and are left out: {data.unavailable.map((s) => SECTION_LABELS[s]).join(", ")}. If the app asked for a database update, run it and reload this page.
        </Alert>
      ) : null}

      {missing.length ? (
        <Alert tone="info" className="mb-6 print:hidden">
          <strong className="font-semibold">{included.length ? "Not in this report yet (only you see this note):" : "There is nothing to report for this brand yet."}</strong>
          <ul className="mt-2 space-y-1">
            {missing.map((s) => (
              <li key={s}>
                <Link href={linkFor[s]} className="font-semibold text-brand-700 hover:text-brand-600">
                  {SECTION_LABELS[s]}
                </Link>
                : {SECTION_HOW_TO_ADD[s]}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {included.length ? <ClientReportDocument data={data} /> : null}
    </div>
  );
}
