import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Bot } from "lucide-react";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getAiSpend } from "@/lib/services/client-collab";
import { agentLabel, formatUsd } from "@/lib/domain/ai-usage";
import { formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "AI costs" };

export default async function AiCostsPage() {
  const ws = await requireWorkspace();
  const spend = await getAiSpend(await createClient(), ws);

  return (
    <>
      <Link href="/clients" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Command centre
      </Link>
      <PageHeader
        eyebrow="AI API expenditure"
        title="Claude API costs by client"
        description="Every AI step is logged with its token counts. Costs are estimates at Claude API list prices in US dollars; your Claude Console bill is the final figure."
      >
        {spend ? (
          <HeroStats
            items={[
              { label: "This month", value: formatUsd(spend.total.thisMonth) },
              { label: "Last month", value: formatUsd(spend.total.lastMonth) },
              { label: "AI calls this month", value: formatNumber(spend.total.calls) },
              { label: "Tokens this month", value: formatNumber(spend.total.tokens) },
            ]}
          />
        ) : null}
      </PageHeader>

      {!spend ? (
        <Card>
          <EmptyState icon={Bot} title="Run the client portal database update" description="AI costs are recorded once the update has been run." />
        </Card>
      ) : !spend.byBrand.length ? (
        <Card>
          <EmptyState icon={Bot} title="No AI usage recorded yet" description="Run any agent for a brand; its cost shows up here straight away." />
        </Card>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="By client" />
            <table className="w-full text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3">Brand</th>
                  <th className="px-5 py-3 text-right">This month</th>
                  <th className="px-5 py-3 text-right">Last month</th>
                  <th className="px-5 py-3 text-right">Calls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {spend.byBrand.map((b) => (
                  <tr key={b.id}>
                    <td className="px-5 py-3 font-medium">{b.id === "agency" ? b.name : <Link href={`/clients/${b.id}`} className="hover:text-brand-600">{b.name}</Link>}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatUsd(b.thisMonth)}</td>
                    <td className="px-5 py-3 text-right tabular-nums text-muted">{formatUsd(b.lastMonth)}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatNumber(b.calls)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card>
            <CardHeader title="By agent" />
            <table className="w-full text-sm">
              <thead className="bg-canvas/60 text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-5 py-3">Agent</th>
                  <th className="px-5 py-3 text-right">This month</th>
                  <th className="px-5 py-3 text-right">Last month</th>
                  <th className="px-5 py-3 text-right">Calls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {spend.byAgent.map((a) => (
                  <tr key={a.agent}>
                    <td className="px-5 py-3 font-medium">{agentLabel(a.agent)}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatUsd(a.thisMonth)}</td>
                    <td className="px-5 py-3 text-right tabular-nums text-muted">{formatUsd(a.lastMonth)}</td>
                    <td className="px-5 py-3 text-right tabular-nums">{formatNumber(a.calls)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card className="lg:col-span-2">
            <CardBody className="text-sm text-muted">
              Costs before this update was installed were not recorded. To cap spend per client, set an AI budget on the brand&apos;s plan; the command centre turns red when a
              brand goes over it.
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}
