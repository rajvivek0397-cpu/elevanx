import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Boxes, CheckCircle2, IndianRupee, MessageSquarePlus, Package, Sparkles } from "lucide-react";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { Badge } from "@/components/ui/badge";
import { ApprovalStatusBadge, RequestStatusBadge } from "@/components/portal/badges";
import { requireClientBrand } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { collectRecommendations, getAiReports, getCatalogue, getPlan, getSalesSummary, getStock, listApprovals, listRequests } from "@/lib/services/client-portal";
import { labelOf, SERVICES } from "@/lib/domain/client-portal";
import { formatDate, formatINR, formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Brand overview" };

export default async function PortalOverview({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  const { brand } = await requireClientBrand(brandId);
  const supabase = await createClient();
  const [sales, catalogue, stock, reports, approvals, requests, plan] = await Promise.all([
    getSalesSummary(supabase, brandId),
    getCatalogue(supabase, brandId),
    getStock(supabase, brandId),
    getAiReports(supabase, brandId),
    listApprovals(supabase, brandId),
    listRequests(supabase, brandId),
    getPlan(supabase, brandId),
  ]);
  const recs = collectRecommendations(reports).slice(0, 4);
  const pending = approvals.filter((a) => a.status === "pending");
  const openRequests = requests.filter((r) => r.status === "open" || r.status === "in_progress");
  const base = `/portal/${brandId}`;

  return (
    <>
      <PageHeader
        eyebrow={`${brand.category} · managed by ${brand.agencyName}`}
        title={brand.name}
        description={
          sales.dataTo
            ? `Sales figures cover the 30 days up to ${formatDate(sales.dataTo)}, from the marketplace reports shared with ${brand.agencyName}.`
            : `Figures appear here as ${brand.agencyName} loads your marketplace reports.`
        }
      >
        <HeroStats
          items={[
            { label: "Revenue, 30 days", value: sales.dataTo ? formatINR(sales.current.revenue) : "–" },
            { label: "Units sold", value: sales.dataTo ? formatNumber(sales.current.units) : "–" },
            { label: "Listings optimised", value: catalogue.progress.total ? `${catalogue.progress.pct}%` : "–" },
            { label: "Units in stock", value: stock.asOf ? formatNumber(stock.available) : "–" },
          ]}
        />
      </PageHeader>

      {pending.length ? (
        <Link href={`${base}/work`} className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-900 hover:bg-amber-100">
          <span>
            <strong>{pending.length === 1 ? "1 item is" : `${pending.length} items are`} waiting for your approval.</strong> Have a look and approve or ask for changes.
          </span>
          <ArrowRight className="size-4 shrink-0" aria-hidden />
        </Link>
      ) : null}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="SKUs in catalogue" value={catalogue.products.length} icon={Package} href={`${base}/catalogue`} hint={catalogue.avgReadiness !== null ? `Average listing readiness ${catalogue.avgReadiness}/100` : undefined} />
        <StatCard
          label="Revenue change"
          value={sales.revenueChangePct === null ? "–" : `${sales.revenueChangePct > 0 ? "+" : ""}${sales.revenueChangePct}%`}
          icon={IndianRupee}
          href={`${base}/performance`}
          hint="Last 30 days against the 30 days before"
        />
        <StatCard label="SKUs out of stock" value={stock.asOf ? stock.outOfStock.length : "–"} icon={Boxes} href={`${base}/inventory`} hint={stock.asOf ? `Stock as of ${formatDate(stock.asOf)}` : "No stock report yet"} />
        <StatCard label="Open requests" value={openRequests.length} icon={MessageSquarePlus} href={`${base}/requests`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title="Top recommendations"
            description="What the ElevanX AI agents suggest next, reviewed by your account team."
            action={
              <Link href={`${base}/recommendations`} className="text-sm font-semibold text-brand-600">
                See all
              </Link>
            }
          />
          {recs.length ? (
            <ul className="divide-y divide-line">
              {recs.map((r, i) => (
                <li key={i} className="flex gap-3 px-6 py-4 text-sm">
                  <Sparkles className="mt-0.5 size-4 shrink-0 text-brand-500" aria-hidden />
                  <div>
                    <p className="font-semibold text-navy-900">
                      {r.area}
                      {r.target ? ` · ${r.target}` : ""}
                    </p>
                    <p className="mt-0.5 text-navy-800">{r.note}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-6 py-10 text-center text-sm text-muted">No recommendations yet. They appear after the first analysis of your data.</p>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader title="Your plan" />
            <CardBody className="space-y-2 text-sm">
              {plan ? (
                <>
                  <p className="flex items-center justify-between gap-2">
                    <span className="font-display text-lg font-bold text-navy-900">{plan.plan_name}</span>
                    <Badge tone={plan.status === "active" ? "green" : "amber"}>{plan.status}</Badge>
                  </p>
                  {plan.services.length ? (
                    <ul className="flex flex-wrap gap-1.5">
                      {plan.services.map((s) => (
                        <li key={s} className="rounded-full bg-canvas px-2.5 py-0.5 text-xs font-medium text-navy-800">
                          {labelOf(SERVICES, s)}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {plan.renews_on ? <p className="text-muted">Renews {formatDate(plan.renews_on)}</p> : null}
                </>
              ) : (
                <p className="text-muted">Your plan details will appear here.</p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Latest activity" />
            <ul className="divide-y divide-line text-sm">
              {[...approvals.slice(0, 3).map((a) => ({ id: a.id, title: a.title, at: a.created_at, badge: <ApprovalStatusBadge status={a.status} />, href: `${base}/work` })), ...requests.slice(0, 3).map((r) => ({ id: r.id, title: r.title, at: r.created_at, badge: <RequestStatusBadge status={r.status} />, href: `${base}/requests` }))]
                .sort((a, b) => b.at.localeCompare(a.at))
                .slice(0, 5)
                .map((x) => (
                  <li key={x.id}>
                    <Link href={x.href} className="flex items-center justify-between gap-2 px-5 py-3 hover:bg-canvas/60">
                      <span className="min-w-0 truncate">{x.title}</span>
                      {x.badge}
                    </Link>
                  </li>
                ))}
              {!approvals.length && !requests.length ? (
                <li className="px-5 py-6 text-center text-muted">
                  <CheckCircle2 className="mx-auto mb-1 size-5" aria-hidden />
                  Nothing yet.
                </li>
              ) : null}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
