import type { Metadata } from "next";
import { FileText, FolderUp } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { formatBytes } from "@/components/portal/badges";
import { UploadForm } from "@/components/portal/forms";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listFiles } from "@/lib/services/client-portal";
import { uploadDocumentAction } from "@/lib/actions/client-portal";
import { FILE_CATEGORIES, labelOf } from "@/lib/domain/client-portal";
import { formatDateTime } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Documents" };

export default async function PortalDocuments({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  const { brand, canAct } = await requireClientBrand(brandId);
  const files = await listFiles(await createClient(), brandId);

  return (
    <>
      <PageHeader
        eyebrow="Documents"
        title="Share files with your account team"
        description={`SKU sheets, marketplace reports, brand assets and legal documents. Only you and ${brand.agencyName} can open them.`}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
        {canAct ? (
          <Card className="self-start">
            <CardHeader title="Upload a file" />
            <CardBody>
              <UploadForm action={uploadDocumentAction} brandId={brandId} />
            </CardBody>
          </Card>
        ) : null}
        <Card className={canAct ? undefined : "lg:col-span-2"}>
          <CardHeader title="Files" description="Newest first." />
          {files.length ? (
            <ul className="divide-y divide-line text-sm">
              {files.map((f) => (
                <li key={f.id}>
                  <a href={`/files/${f.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-canvas/60">
                    <span className="flex min-w-0 items-center gap-3">
                      <FileText className="size-4 shrink-0 text-brand-600" aria-hidden />
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-navy-900">{f.file_name}</span>
                        <span className="text-xs text-muted">
                          {labelOf(FILE_CATEGORIES, f.category)} · {formatBytes(f.size_bytes)} · {formatDateTime(f.created_at)}
                          {f.note ? ` · ${f.note}` : ""}
                        </span>
                      </span>
                    </span>
                    <Badge tone={f.uploaded_side === "client" ? "blue" : "orange"}>{f.uploaded_side === "client" ? "From you" : `From ${brand.agencyName}`}</Badge>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState icon={FolderUp} title="No files yet" description="Upload your SKU master sheet or marketplace reports to get started." />
          )}
        </Card>
      </div>
    </>
  );
}
