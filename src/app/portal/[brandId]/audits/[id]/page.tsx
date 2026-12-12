import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { OverallScore, AreaScores } from "@/components/audits/report";
import { CategoryScores, FindingsByCategory } from "@/components/audits/website-report";
import { WebsiteReportSections } from "@/components/audits/report-sections";
import { PrintReportButton } from "@/components/audits/print-button";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listAuditFindings, listAuditScores } from "@/lib/services/audits";
import { auditReportSchema } from "@/lib/validation/audit-report";
import { websiteAuditReportSchema, WEBSITE_CATEGORY_KEYS, type WebsiteCategoryKey } from "@/lib/validation/website-audit";
import { uuidSchema } from "@/lib/validation/shared";
import { formatDate } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Website audit" };

// A brand's client sees an audit only after ElevanX approved it, and never
// the findings ElevanX hid. Row Level Security enforces both.
export default async function PortalAudit({ params }: { params: Promise<{ brandId: string; id: string }> }) {
  const { brandId, id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  await requireClientBrand(brandId);
  const supabase = await createClient();
  const { data: job } = await supabase
    .from("audit_jobs")
    .select("id, audit_type, overall_score, report, completed_at, created_at")
    .eq("brand_id", brandId)
    .eq("id", id)
    .eq("status", "completed")
    .eq("review_status", "approved")
    .maybeSingle();
  if (!job || job.audit_type === "launch") notFound();

  const v2 = websiteAuditReportSchema.safeParse(job.report);
  const v1 = v2.success ? null : auditReportSchema.safeParse(job.report);
  const [findings, scores] = v2.success ? await Promise.all([listAuditFindings(supabase, id), listAuditScores(supabase, id)]) : [[], []];
  const categories = scores.length
    ? scores
        .filter((s) => (WEBSITE_CATEGORY_KEYS as readonly string[]).includes(s.category))
        .map((s) => ({ category: s.category as WebsiteCategoryKey, weight: s.weight, score: s.score, passed: s.checks_passed, warnings: s.checks_warning, failed: s.checks_failed, unavailable: s.checks_unavailable }))
    : v2.success
      ? v2.data.categories
      : [];
  const notChecked = v2.success ? v2.data.checks.filter((c) => c.status === "unavailable") : [];

  return (
    <>
      <Link href={`/portal/${brandId}/work`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Approvals & reports
      </Link>
      <PageHeader
        eyebrow="Website audit"
        title="Your website health report"
        description={`Audit date ${formatDate(job.completed_at ?? job.created_at)} · reviewed and approved by your ElevanX team`}
        actions={<PrintReportButton />}
      />

      <div className="space-y-6">
        <Card>
          <CardHeader title="Executive summary" />
          <CardBody className="space-y-4">
            <OverallScore score={job.overall_score} />
            <p className="text-sm leading-relaxed text-navy-800">{v2.success ? v2.data.summary : v1?.success ? v1.data.summary : ""}</p>
          </CardBody>
        </Card>

        {v2.success ? (
          <>
            <WebsiteReportSections report={v2.data} findings={findings} />
            <Card>
              <CardHeader title="Technical score by category" description="Each category is scored from measurable checks on your website. Checks we couldn't run are left out, not counted against you." />
              <CardBody>
                <CategoryScores categories={categories} />
              </CardBody>
            </Card>
            <FindingsByCategory findings={findings} />
            {notChecked.length ? (
              <Card>
                <CardHeader title="Not checked this time" description="These checks need data the audit could not read. They don't affect your score." />
                <CardBody>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
                    {notChecked.map((c) => (
                      <li key={c.id}>
                        <span className="font-medium text-navy-800">{c.title}:</span> {c.evidence}
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            ) : null}
            {v2.data.limitations.length || v2.data.crawl.notes.length ? (
              <Card>
                <CardHeader title="Limitations and missing data" description="What this audit could not see. Nothing here was guessed." />
                <CardBody>
                  <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
                    {[...v2.data.crawl.notes, ...v2.data.limitations].map((l, i) => (
                      <li key={i}>{l}</li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            ) : null}
          </>
        ) : v1?.success ? (
          <Card>
            <CardHeader title="Scores" />
            <CardBody>
              <AreaScores areas={v1.data.areas} />
            </CardBody>
          </Card>
        ) : null}
      </div>
    </>
  );
}
