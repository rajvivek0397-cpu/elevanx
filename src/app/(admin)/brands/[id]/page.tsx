import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ClipboardCheck, Gauge, ExternalLink, FileSearch, FileText, Mail, Package, Pencil, Phone, ScanSearch, Upload, User } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { BrandStatusSelect } from "@/components/brands/status-select";
import { DeleteBrandButton } from "@/components/brands/delete-brand-button";
import { AuditStatusBadge, OnboardingBadge } from "@/components/status-badges";
import { ScoreBadge } from "@/components/audits/report";
import { TaskForm } from "@/components/tasks/task-form";
import { TaskList } from "@/components/tasks/task-list";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrand, getBrandSummary } from "@/lib/services/brands";
import { listTasks } from "@/lib/services/tasks";
import { listIntelligenceRuns } from "@/lib/services/product-intelligence";
import { ScorePill } from "@/components/intelligence/score";
import { canDeleteBrands, countryName } from "@/lib/domain/constants";
import { formatDate, formatDateTime, formatNumber } from "@/lib/domain/format";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Brand profile" };

export default async function BrandProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const brand = await getBrand(supabase, ws, id);
  if (!brand) notFound();
  const [summary, tasks, analyses] = await Promise.all([
    getBrandSummary(supabase, ws, id),
    listTasks(supabase, ws, { brandId: id }),
    listIntelligenceRuns(supabase, ws, { brandId: id, limit: 3 }),
  ]);

  return (
    <>
      <Link href="/brands" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Brands
      </Link>

      <PageHeader
        eyebrow="Brand profile"
        title={
          <span className="flex flex-wrap items-center gap-3">
            {brand.name}
            <OnboardingBadge status={brand.onboarding_status} />
          </span>
        }
        description={`${brand.category} · ${countryName(brand.country)} · Added ${formatDate(brand.created_at)}`}
        actions={
          <>
            <ButtonLink href={`/brands/${brand.id}/report`}>
              <FileText className="size-4" aria-hidden /> Client report
            </ButtonLink>
            <ButtonLink href={`/clients/${brand.id}`} variant="secondary">
              <Gauge className="size-4" aria-hidden /> Client portal
            </ButtonLink>
            <ButtonLink href={`/client-onboarding/${brand.id}`} variant="secondary">
              <ClipboardCheck className="size-4" aria-hidden /> Onboarding checklist
            </ButtonLink>
            <ButtonLink href={`/uploads/${brand.id}`} variant="secondary">
              <Upload className="size-4" aria-hidden /> Data uploads
            </ButtonLink>
            <ButtonLink href={`/products?brand=${brand.id}`} variant="secondary">
              <Package className="size-4" aria-hidden /> Products
            </ButtonLink>
            {ws.canWrite ? (
              <ButtonLink href={`/brands/${brand.id}/edit`} variant="secondary">
                <Pencil className="size-4" aria-hidden /> Edit
              </ButtonLink>
            ) : null}
            {canDeleteBrands(ws.role) ? (
              <DeleteBrandButton
                brandId={brand.id}
                brandName={brand.name}
                linked={{ products: summary.productCount, audits: summary.auditCount, tasks: summary.taskCount }}
              />
            ) : null}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader title="Profile" />
            <CardBody>
              <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted">Website</dt>
                  <dd className="mt-0.5">
                    {brand.website_url ? (
                      <a href={brand.website_url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 font-medium text-brand-600 hover:text-brand-700">
                        {brand.website_url.replace(/^https?:\/\//, "")}
                        <ExternalLink className="size-3.5" aria-hidden />
                      </a>
                    ) : (
                      <span className="text-muted">Not added</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Category</dt>
                  <dd className="mt-0.5 font-medium">{brand.category}</dd>
                </div>
                <div>
                  <dt className="text-muted">Country</dt>
                  <dd className="mt-0.5 font-medium">{countryName(brand.country)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Last updated</dt>
                  <dd className="mt-0.5 font-medium">{formatDateTime(brand.updated_at)}</dd>
                </div>
                {brand.notes ? (
                  <div className="sm:col-span-2">
                    <dt className="text-muted">Notes</dt>
                    <dd className="mt-0.5 whitespace-pre-line">{brand.notes}</dd>
                  </div>
                ) : null}
              </dl>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Onboarding tasks" description="Track what's needed to get this brand live." />
            <TaskList tasks={tasks} canWrite={ws.canWrite} emptyText="No tasks for this brand yet." />
            {ws.canWrite ? <TaskForm brandId={brand.id} /> : null}
          </Card>
        </div>

        <div className="space-y-6">
          <Card>
            <CardBody className="space-y-4">
              <BrandStatusSelect brandId={brand.id} status={brand.onboarding_status} disabled={!ws.canWrite} />
              <div className="grid grid-cols-2 gap-3 border-t border-line pt-4 text-sm">
                <div>
                  <p className="text-muted">SKUs</p>
                  <p className="text-xl font-semibold tabular-nums">{formatNumber(summary.productCount)}</p>
                </div>
                <div>
                  <p className="text-muted">Open tasks</p>
                  <p className="text-xl font-semibold tabular-nums">{formatNumber(summary.openTaskCount)}</p>
                </div>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Contact" />
            <CardBody className="space-y-2.5 text-sm">
              {brand.contact_name || brand.contact_email || brand.contact_phone ? (
                <>
                  {brand.contact_name ? (
                    <p className="flex items-center gap-2">
                      <User className="size-4 text-muted" aria-hidden /> {brand.contact_name}
                    </p>
                  ) : null}
                  {brand.contact_email ? (
                    <a href={`mailto:${brand.contact_email}`} className="flex items-center gap-2 text-brand-600 hover:text-brand-700">
                      <Mail className="size-4 text-muted" aria-hidden /> {brand.contact_email}
                    </a>
                  ) : null}
                  {brand.contact_phone ? (
                    <a href={`tel:${brand.contact_phone.replace(/[\s-]/g, "")}`} className="flex items-center gap-2 text-brand-600 hover:text-brand-700">
                      <Phone className="size-4 text-muted" aria-hidden /> {brand.contact_phone}
                    </a>
                  ) : null}
                </>
              ) : (
                <p className="text-muted">No contact added.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Product intelligence"
              action={
                ws.canWrite ? (
                  <ButtonLink href={`/intelligence/new?brand=${brand.id}`} variant="ghost" size="sm">
                    <FileSearch className="size-4" aria-hidden /> Analyse SKUs
                  </ButtonLink>
                ) : null
              }
            />
            {analyses.length ? (
              <ul className="divide-y divide-line">
                {analyses.map((a) => (
                  <li key={a.id}>
                    <Link href={`/intelligence/${a.id}`} className="flex items-center justify-between gap-2 px-5 py-3 text-sm hover:bg-canvas/60">
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-navy-900">{a.file_name}</span>
                        <span className="text-xs text-muted">
                          {formatNumber(a.sku_count)} SKUs · {formatDateTime(a.created_at)}
                        </span>
                      </span>
                      <ScorePill score={a.averageReadiness} />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-center text-sm text-muted">No SKU sheet analysed yet.</p>
            )}
          </Card>

          <Card>
            <CardHeader
              title="Audits"
              action={
                ws.canWrite ? (
                  <ButtonLink href={`/audits?brand=${brand.id}`} variant="ghost" size="sm">
                    <ScanSearch className="size-4" aria-hidden /> New audit
                  </ButtonLink>
                ) : null
              }
            />
            {summary.audits.length ? (
              <ul className="divide-y divide-line">
                {summary.audits.map((a) => (
                  <li key={a.id}>
                    <Link href={`/audits/${a.id}`} className="flex items-center justify-between gap-2 px-5 py-3 text-sm hover:bg-canvas/60">
                      <span className="text-muted">{formatDateTime(a.created_at)}</span>
                      <span className="flex items-center gap-2">
                        {a.status === "completed" ? <ScoreBadge score={a.overall_score} /> : null}
                        <AuditStatusBadge status={a.status} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-5 py-6 text-center text-sm text-muted">No audits requested yet.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
