import type { Metadata } from "next";
import Link from "next/link";
import { CalendarClock, FileUp, Handshake, Mail, ScanSearch, Search, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { ProspectForm } from "@/components/sales/prospect-form";
import { ImportProspects } from "@/components/sales/import-prospects";
import { FindBrands } from "@/components/sales/find-brands";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listProspects, parsePresence } from "@/lib/services/sales";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { cn } from "@/lib/cn";
import { hostnameOf } from "@/lib/domain/format";
import {
  OPEN_STAGES,
  PRESENCE_LABELS,
  PRESENCE_TONES,
  SALES_STAGE_LABELS,
  SALES_STAGE_TONES,
  SALES_STAGES,
  followUpLabel,
  todayInIndia,
  type SalesStage,
} from "@/lib/domain/sales";

export const metadata: Metadata = { title: "Sales pipeline" };

const STEPS = [
  { icon: Search, title: "Find brands", text: "Add prospects by hand, import a list, or let Claude search the web for brands that don't sell online yet." },
  { icon: ScanSearch, title: "Check and audit", text: "ElevanX checks each website for a shop and marketplace links, then writes a personalised audit." },
  { icon: Mail, title: "Draft the emails", text: "Claude drafts a cold email and follow-ups from the audit. You read, edit and send them from your own mailbox." },
  { icon: CalendarClock, title: "Follow up", text: "Mark emails as sent and the next follow-up is scheduled. Log calls and notes, move the stage, add won brands." },
];

type Filter = "open" | "all" | SalesStage;

export default async function SalesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const raw = typeof sp.stage === "string" ? sp.stage : "open";
  const filter: Filter = raw === "all" || (SALES_STAGES as readonly string[]).includes(raw) ? (raw as Filter) : "open";
  const ws = await requireWorkspace();
  const prospects = await listProspects(await createClient(), ws);
  const today = todayInIndia();
  const claude = isClaudeConfigured();

  const open = prospects.filter((p) => OPEN_STAGES.includes(p.stage));
  const due = open
    .filter((p) => p.next_follow_up_on && p.next_follow_up_on <= today)
    .sort((a, b) => (a.next_follow_up_on ?? "").localeCompare(b.next_follow_up_on ?? ""));
  const shown = filter === "open" ? open : filter === "all" ? prospects : prospects.filter((p) => p.stage === filter);
  const counts = Object.fromEntries(SALES_STAGES.map((s) => [s, prospects.filter((p) => p.stage === s).length])) as Record<SalesStage, number>;

  const tabs: { key: Filter; label: string; count: number }[] = [
    { key: "open", label: "Open", count: open.length },
    ...SALES_STAGES.filter((s) => counts[s] > 0).map((s) => ({ key: s as Filter, label: SALES_STAGE_LABELS[s], count: counts[s] })),
    { key: "all", label: "All", count: prospects.length },
  ];

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Sales pipeline"
        description="Find brands that aren't selling online yet, audit their website, and win them with a personal email and steady follow-ups. Nothing is sent automatically."
      >
        <HeroStats
          items={[
            { label: "Open prospects", value: open.length },
            { label: "Follow-ups due", value: due.length },
            { label: "Contacted", value: prospects.filter((p) => p.last_contacted_on).length },
            { label: "Won", value: counts.won },
          ]}
        />
      </PageHeader>

      {!prospects.length ? (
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
      ) : null}

      {due.length ? (
        <Card className="mb-6">
          <CardHeader title="Follow-ups due" description={`Prospects to contact today or overdue, oldest first. Today is ${today}.`} />
          <ul className="divide-y divide-line">
            {due.map((p) => {
              const label = followUpLabel(p.next_follow_up_on, today);
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-6 py-3 text-sm">
                  <Link href={`/sales/${p.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                    {p.company_name}
                  </Link>
                  <Badge tone={SALES_STAGE_TONES[p.stage]}>{SALES_STAGE_LABELS[p.stage]}</Badge>
                  {label ? <Badge tone={label.tone}>{label.text}</Badge> : null}
                  <span className="text-muted">{p.contact_name ?? p.contact_email ?? ""}</span>
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}

      <Card className="mb-6">
        <CardHeader title="Prospects" description="Click a prospect to check its website, write the audit and draft emails." />
        <div className="flex flex-wrap gap-2 border-b border-line/80 px-6 py-3">
          {tabs.map((t) => (
            <Link
              key={t.key}
              href={t.key === "open" ? "/sales" : `/sales?stage=${t.key}`}
              aria-current={filter === t.key ? "page" : undefined}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-semibold",
                filter === t.key ? "bg-navy-900 text-white" : "bg-canvas text-navy-700 hover:bg-navy-900/5",
              )}
            >
              {t.label} <span className="opacity-60">{t.count}</span>
            </Link>
          ))}
        </div>
        {shown.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Prospect</th>
                  <th scope="col" className="px-6 py-3 font-medium">Stage</th>
                  <th scope="col" className="px-6 py-3 font-medium">Online presence</th>
                  <th scope="col" className="px-6 py-3 font-medium">Audit</th>
                  <th scope="col" className="px-6 py-3 font-medium">Next follow-up</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((p) => {
                  const presence = parsePresence(p.presence);
                  const label = OPEN_STAGES.includes(p.stage) ? followUpLabel(p.next_follow_up_on, today) : null;
                  return (
                    <tr key={p.id} className="hover:bg-canvas/60">
                      <td className="px-6 py-3">
                        <Link href={`/sales/${p.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                          {p.company_name}
                        </Link>
                        <span className="block text-xs text-muted">
                          {[p.category, p.city, p.website_url ? hostnameOf(p.website_url) : null].filter(Boolean).join(" · ") || "No details yet"}
                          {p.source === "ai_research" ? " · found by Claude (estimate)" : ""}
                        </span>
                      </td>
                      <td className="px-6 py-3">
                        <Badge tone={SALES_STAGE_TONES[p.stage]}>{SALES_STAGE_LABELS[p.stage]}</Badge>
                      </td>
                      <td className="px-6 py-3">
                        {presence ? <Badge tone={PRESENCE_TONES[presence.verdict]}>{PRESENCE_LABELS[presence.verdict]}</Badge> : <span className="text-muted">Not checked</span>}
                      </td>
                      <td className="px-6 py-3 text-muted">
                        {p.audit_status === "running"
                          ? "Running…"
                          : p.audit_status === "failed"
                            ? "Failed"
                            : p.audit_score !== null
                              ? `${p.audit_score}/100`
                              : p.audit_status === "completed"
                                ? "Written"
                                : "Not yet"}
                      </td>
                      <td className="px-6 py-3">{label ? <Badge tone={label.tone}>{label.text}</Badge> : <span className="text-muted">–</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            icon={Handshake}
            title={prospects.length ? "No prospects at this stage" : "No prospects yet"}
            description={prospects.length ? "Pick another stage above." : "Add your first prospect below: by hand, from a file, or with Claude's web research."}
          />
        )}
      </Card>

      {ws.canWrite ? (
        <div className="grid gap-6 xl:grid-cols-3">
          <Card>
            <CardHeader title={<span className="inline-flex items-center gap-2"><UserPlus className="size-4 text-brand-600" aria-hidden /> Add a prospect</span>} description="A brand you met, were referred to, or found yourself." />
            <CardBody>
              <ProspectForm />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={<span className="inline-flex items-center gap-2"><FileUp className="size-4 text-brand-600" aria-hidden /> Import a list</span>} description="Excel or CSV, e.g. a trade fair or directory list." />
            <CardBody>
              <ImportProspects />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={<span className="inline-flex items-center gap-2"><Search className="size-4 text-brand-600" aria-hidden /> Find brands with Claude</span>} description="Web research, shown as an estimate with sources." />
            <CardBody>
              <FindBrands enabled={claude} />
            </CardBody>
          </Card>
        </div>
      ) : null}
    </>
  );
}
