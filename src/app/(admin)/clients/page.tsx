import type { Metadata } from "next";
import Link from "next/link";
import { Bot, CheckCircle2, Gauge, IndianRupee, MessageSquarePlus, Users } from "lucide-react";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { OnboardingBadge } from "@/components/status-badges";
import { ApprovalStatusBadge, RequestStatusBadge } from "@/components/portal/badges";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getCommandCentre, listOrgApprovals, listOrgRequests } from "@/lib/services/client-collab";
import { formatUsd } from "@/lib/domain/ai-usage";
import { formatDateTime, formatINR, formatNumber } from "@/lib/domain/format";
import type { Enums } from "@/types/database";
import { HIGH_CUSTOMER_RETURN_PCT, HIGH_RTO_PCT } from "@/lib/domain/returns";

export const metadata: Metadata = { title: "Command centre" };

export default async function CommandCentrePage() {
  const ws = await requireWorkspace();
  const supabase = await createClient();
  const [centre, requests, approvals] = await Promise.all([
    getCommandCentre(supabase, ws),
    listOrgRequests(supabase, ws, { openOnly: true }),
    listOrgApprovals(supabase, ws, {}),
  ]);
  if (!centre) {
    return (
      <Card>
        <EmptyState icon={Gauge} title="Run the client portal database update" description="Run supabase/sql-editor/2026-12-12-client-portal-4-steps.sql in the Supabase SQL editor, then reload." />
      </Card>
    );
  }
  const t = centre.totals;
  const recentApprovals = approvals.filter((a) => a.status !== "withdrawn").slice(0, 8);

  return (
    <>
      <PageHeader
        eyebrow="Agency command centre"
        title="All clients at a glance"
        description="Plans, client logins, open requests, approvals waiting on clients, returns and RTO, and AI spend for every brand."
        actions={
          <ButtonLink href="/clients/ai-costs" variant="secondary">
            <Bot className="size-4" aria-hidden /> AI costs
          </ButtonLink>
        }
      >
        <HeroStats
          items={[
            { label: "Monthly plan revenue", value: formatINR(t.monthlyRevenue) },
            { label: "Open client requests", value: formatNumber(t.openRequests) },
            { label: "Awaiting client approval", value: formatNumber(t.pendingApprovals) },
            { label: "AI spend this month", value: formatUsd(t.aiSpendUsd) },
          ]}
        />
      </PageHeader>

      <Card className="mb-6">
        <CardHeader title="Brands" description={`${centre.brands.length} brands · ${t.activePlans} on an active plan · ${formatNumber(t.openTasks)} open tasks`} />
        {centre.brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3">Brand</th>
                  <th className="px-5 py-3">Plan</th>
                  <th className="px-5 py-3 text-right">Fee / month</th>
                  <th className="px-5 py-3 text-center">Client logins</th>
                  <th className="px-5 py-3 text-center">Requests</th>
                  <th className="px-5 py-3 text-center">Approvals</th>
                  <th className="px-5 py-3 text-center">Tasks</th>
                  <th className="px-5 py-3 text-right">Returns / RTO</th>
                  <th className="px-5 py-3 text-right">AI this month</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {centre.brands.map((b) => {
                  const over = b.plan?.aiBudgetUsd != null && b.aiSpendUsd > b.plan.aiBudgetUsd;
                  return (
                    <tr key={b.id} className="hover:bg-canvas/50">
                      <td className="px-5 py-3">
                        <Link href={`/clients/${b.id}`} className="font-semibold text-navy-900 hover:text-brand-600">
                          {b.name}
                        </Link>
                        <span className="mt-0.5 flex items-center gap-2 text-xs text-muted">
                          {b.category} <OnboardingBadge status={b.onboarding_status as Enums<"onboarding_status">} />
                        </span>
                      </td>
                      <td className="px-5 py-3">{b.plan ? <Badge tone={b.plan.status === "active" ? "green" : "amber"}>{b.plan.name}</Badge> : <span className="text-muted">No plan</span>}</td>
                      <td className="px-5 py-3 text-right tabular-nums">{b.plan ? formatINR(b.plan.monthlyFee) : "–"}</td>
                      <td className="px-5 py-3 text-center tabular-nums">
                        {b.clientLogins}
                        {b.pendingInvites ? <span className="block text-xs text-muted">+{b.pendingInvites} invited</span> : null}
                      </td>
                      <td className="px-5 py-3 text-center tabular-nums">{b.openRequests ? <Badge tone="orange">{b.openRequests}</Badge> : "0"}</td>
                      <td className="px-5 py-3 text-center tabular-nums">{b.pendingApprovals ? <Badge tone="amber">{b.pendingApprovals}</Badge> : "0"}</td>
                      <td className="px-5 py-3 text-center tabular-nums">{b.openTasks}</td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        {b.returns && b.returns.shipped ? (
                          <Link href={`/returns/${b.id}`} className="hover:text-brand-600" title="Customer return rate / RTO rate">
                            <span className={(b.returns.customerReturnRatePct ?? 0) >= HIGH_CUSTOMER_RETURN_PCT ? "font-semibold text-red-700" : ""}>{b.returns.customerReturnRatePct ?? 0}%</span>
                            {" / "}
                            <span className={(b.returns.rtoRatePct ?? 0) >= HIGH_RTO_PCT ? "font-semibold text-red-700" : ""}>{b.returns.rtoRatePct ?? 0}%</span>
                          </Link>
                        ) : (
                          <span className="text-muted">–</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        {over ? <Badge tone="red">{formatUsd(b.aiSpendUsd)}</Badge> : formatUsd(b.aiSpendUsd)}
                        {b.plan?.aiBudgetUsd != null ? <span className="block text-xs text-muted">of {formatUsd(b.plan.aiBudgetUsd)}</span> : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Users} title="No brands yet" action={<ButtonLink href="/brands/new">Add a brand</ButtonLink>} />
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Open client requests" description="Reply from the brand's client page." />
          {requests.length ? (
            <ul className="divide-y divide-line text-sm">
              {requests.slice(0, 10).map((r) => (
                <li key={r.id}>
                  <Link href={`/clients/${r.brand_id}#requests`} className="flex items-center justify-between gap-2 px-5 py-3 hover:bg-canvas/60">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-navy-900">{r.title}</span>
                      <span className="text-xs text-muted">
                        {r.brands?.name} · {formatDateTime(r.created_at)}
                      </span>
                    </span>
                    <RequestStatusBadge status={r.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center justify-center gap-2 px-5 py-8 text-sm text-muted">
              <MessageSquarePlus className="size-4" aria-hidden /> No open requests.
            </p>
          )}
        </Card>
        <Card>
          <CardHeader title="Approvals" description="Latest items sent to clients." />
          {recentApprovals.length ? (
            <ul className="divide-y divide-line text-sm">
              {recentApprovals.map((a) => (
                <li key={a.id}>
                  <Link href={`/clients/${a.brand_id}#approvals`} className="flex items-center justify-between gap-2 px-5 py-3 hover:bg-canvas/60">
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-navy-900">{a.title}</span>
                      <span className="text-xs text-muted">
                        {a.brands?.name} · {formatDateTime(a.created_at)}
                      </span>
                    </span>
                    <ApprovalStatusBadge status={a.status} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center justify-center gap-2 px-5 py-8 text-sm text-muted">
              <CheckCircle2 className="size-4" aria-hidden /> Nothing sent for approval yet.
            </p>
          )}
        </Card>
      </div>
      <p className="mt-6 flex items-center gap-2 text-sm text-muted">
        <IndianRupee className="size-4" aria-hidden /> Monthly reports for a brand: open the brand and use <strong>Client report</strong>, then upload the PDF under its
        documents as a &ldquo;Report&rdquo; so the client sees it in their portal.
      </p>
    </>
  );
}
