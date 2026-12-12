import type { Metadata } from "next";
import { Sparkles } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { collectRecommendations, getAiReports } from "@/lib/services/client-portal";
import { formatDate } from "@/lib/domain/format";

export const metadata: Metadata = { title: "AI recommendations" };

const URGENCY: Record<string, { label: string; tone: BadgeTone }> = {
  today: { label: "Today", tone: "red" },
  this_week: { label: "This week", tone: "amber" },
  this_month: { label: "This month", tone: "blue" },
};

export default async function PortalRecommendations({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  const { brand } = await requireClientBrand(brandId);
  const reports = await getAiReports(await createClient(), brandId);
  const recs = collectRecommendations(reports);
  const research = reports.research?.report;
  const summaries = [
    { title: "Marketplaces", r: reports.performance },
    { title: "Stock", r: reports.inventory },
    { title: "Pricing", r: reports.pricing },
    { title: "Advertising", r: reports.ads },
    { title: "Market", r: reports.research },
  ].filter((x) => x.r && typeof (x.r.report as { headline?: unknown }).headline === "string");

  return (
    <>
      <PageHeader
        eyebrow="AI recommendations"
        title="What to do next"
        description={`Suggestions from the ElevanX AI agents, based on your own data. ${brand.agencyName} reviews them and carries out the agreed work.`}
      />

      {summaries.length ? (
        <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {summaries.map((s) => (
            <Card key={s.title}>
              <CardBody>
                <p className="eyebrow text-brand-600">{s.title}</p>
                <p className="mt-1 text-sm font-semibold text-navy-900">{(s.r!.report as { headline: string }).headline}</p>
                <p className="mt-2 text-xs text-muted">Updated {formatDate(s.r!.updatedAt)}</p>
              </CardBody>
            </Card>
          ))}
        </div>
      ) : null}

      <Card className="mb-6">
        <CardHeader title="Actions" description="Most urgent first." />
        {recs.length ? (
          <ul className="divide-y divide-line">
            {recs.map((r, i) => (
              <li key={i} className="flex flex-wrap items-start gap-3 px-6 py-4 text-sm">
                <Badge tone="navy">{r.area}</Badge>
                <div className="min-w-0 flex-1">
                  {r.target ? <p className="font-semibold text-navy-900">{r.target}</p> : null}
                  <p className="text-navy-800">{r.note}</p>
                </div>
                {r.urgency ? <Badge tone={URGENCY[r.urgency].tone}>{URGENCY[r.urgency].label}</Badge> : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Sparkles} title="No recommendations yet" description="They appear after your account team runs the first analysis of your sales, stock, pricing or ads." />
        )}
      </Card>

      {research && Array.isArray(research.keywords_to_target) && research.keywords_to_target.length ? (
        <Card>
          <CardHeader title="Search terms to target" description="From the latest market research." />
          <CardBody className="flex flex-wrap gap-2">
            {research.keywords_to_target.map((k) => (
              <span key={k} className="rounded-full bg-canvas px-3 py-1 text-sm text-navy-800">
                {k}
              </span>
            ))}
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
