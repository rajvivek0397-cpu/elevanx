import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { AutoRefresh } from "@/components/audits/auto-refresh";
import { AreaScores, AreaSection, OverallScore, TopActions } from "@/components/audits/report";
import { ProspectAuditButton } from "@/components/sales/audit-button";
import { PipelineForm } from "@/components/sales/pipeline-form";
import { ProspectForm } from "@/components/sales/prospect-form";
import { ActivityForm } from "@/components/sales/activity-form";
import { EmailDrafter } from "@/components/sales/email-drafter";
import { EmailCard } from "@/components/sales/email-card";
import { ConvertToBrand } from "@/components/sales/convert-brand";
import { DeleteProspectButton } from "@/components/sales/delete-prospect-button";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getProspect, parsePresence, parseProspectAudit } from "@/lib/services/sales";
import { isAuditEngineConfigured } from "@/lib/audit-engine/config";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { isStalledRun } from "@/lib/domain/audits";
import { formatDateTime, hostnameOf } from "@/lib/domain/format";
import { uuidSchema } from "@/lib/validation/shared";
import { AUDIT_AREA_DESCRIPTIONS, AUDIT_AREA_KEYS, AUDIT_AREA_LABELS } from "@/lib/validation/audit-report";
import {
  ACTIVITY_KIND_LABELS,
  PRESENCE_LABELS,
  PRESENCE_TONES,
  SALES_SOURCE_LABELS,
  SALES_STAGE_LABELS,
  SALES_STAGE_TONES,
  followUpLabel,
  guessBrandCategory,
  marketplaceSearchLinks,
  presenceFit,
  todayInIndia,
} from "@/lib/domain/sales";

export const metadata: Metadata = { title: "Prospect" };
// The website check and audit run after the button's response, within this limit.
export const maxDuration = 300;

export default async function ProspectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ws = await requireWorkspace();
  const data = await getProspect(await createClient(), ws, id);
  if (!data) notFound();
  const { prospect: p, emails, activities } = data;

  const today = todayInIndia();
  const presence = parsePresence(p.presence);
  const audit = parseProspectAudit(p.audit);
  const running = p.audit_status === "running" && !isStalledRun({ status: p.audit_status, started_at: p.audit_started_at });
  const fit = presence ? presenceFit(presence.verdict) : null;
  const due = followUpLabel(p.next_follow_up_on, today);
  const sourceUrls = Array.isArray(p.source_urls) ? p.source_urls.filter((u): u is string => typeof u === "string") : [];
  const anySent = emails.some((e) => e.status === "sent");

  return (
    <>
      <AutoRefresh active={running} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href="/sales" className="inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
          <ArrowLeft className="size-4" aria-hidden /> Sales pipeline
        </Link>
        {ws.canWrite ? <DeleteProspectButton id={p.id} /> : null}
      </div>

      <header className="mb-6 space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-3xl font-extrabold tracking-tight text-navy-900">{p.company_name}</h1>
          <Badge tone={SALES_STAGE_TONES[p.stage]}>{SALES_STAGE_LABELS[p.stage]}</Badge>
          {due && p.stage !== "won" && p.stage !== "lost" ? <Badge tone={due.tone}>Follow-up: {due.text}</Badge> : null}
        </div>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          {p.website_url ? (
            <a href={p.website_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-brand-600 hover:text-brand-700">
              {hostnameOf(p.website_url)} <ExternalLink className="size-3" aria-hidden />
            </a>
          ) : (
            <span>No website</span>
          )}
          {p.category ? <span>{p.category}</span> : null}
          {p.city ? <span>{p.city}</span> : null}
          <span>{SALES_SOURCE_LABELS[p.source]}</span>
          {p.last_contacted_on ? <span>Last contacted {p.last_contacted_on}</span> : null}
          {p.brand_id ? (
            <Link href={`/brands/${p.brand_id}`} className="font-semibold text-brand-600 hover:text-brand-700">
              Open the brand
            </Link>
          ) : null}
        </p>
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          {p.source === "ai_research" && p.source_note ? (
            <Alert>
              <p>
                <strong>Why Claude suggested this brand (estimate, check it):</strong> {p.source_note}
              </p>
              {sourceUrls.length ? (
                <p className="mt-1 flex flex-wrap gap-x-3 text-xs">
                  Sources:
                  {sourceUrls.map((u) => (
                    <a key={u} href={u} target="_blank" rel="noreferrer noopener" className="underline">
                      {hostnameOf(u)}
                    </a>
                  ))}
                </p>
              ) : null}
            </Alert>
          ) : null}

          <Card>
            <CardHeader
              title="Online presence and audit"
              description="ElevanX reads the home page and a few product pages, like the Brand Health Audit. Marketplaces are not searched or scraped."
            />
            <CardBody className="space-y-4">
              {presence ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={PRESENCE_TONES[presence.verdict]}>{PRESENCE_LABELS[presence.verdict]}</Badge>
                    {fit ? <Badge tone={fit.tone}>{fit.label} for ElevanX</Badge> : null}
                    <span className="text-xs text-muted">Checked {formatDateTime(presence.checked_at)}</span>
                  </div>
                  {presence.verdict !== "no_website" && presence.verdict !== "unreachable" ? (
                    <dl className="grid gap-3 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-muted">Shop on the website</dt>
                        <dd className="text-navy-900">
                          {presence.has_online_store
                            ? `Yes${presence.products_with_price ? `, ${presence.products_with_price} products with prices` : ""}${presence.public_product_feed ? " (Shopify store)" : ""}`
                            : "No cart or prices found"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-muted">Marketplaces linked</dt>
                        <dd className="text-navy-900">{presence.marketplace_links.length ? presence.marketplace_links.join(", ") : "None found on the website"}</dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-muted">Social media</dt>
                        <dd className="text-navy-900">{presence.social_links.length ? presence.social_links.join(", ") : "None found"}</dd>
                      </div>
                      <div>
                        <dt className="text-xs uppercase tracking-wide text-muted">Pages read</dt>
                        <dd className="text-navy-900">{presence.pages_checked}</dd>
                      </div>
                    </dl>
                  ) : null}
                  {presence.notes.length ? (
                    <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted">
                      {presence.notes.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-muted">Not checked yet.</p>
              )}

              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="text-muted">Check by hand:</span>
                {marketplaceSearchLinks(p.company_name).map((l) => (
                  <a key={l.url} href={l.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-brand-600 hover:text-brand-700">
                    {l.label} <ExternalLink className="size-3" aria-hidden />
                  </a>
                ))}
              </p>

              {p.audit_status === "failed" && p.audit_error ? <Alert tone="error">{p.audit_error}</Alert> : null}
              {!isAuditEngineConfigured() && p.website_url ? (
                <Alert>The written audit needs the Claude API key (ANTHROPIC_API_KEY). Without it, only the presence check runs.</Alert>
              ) : null}
              {ws.canWrite ? <ProspectAuditButton id={p.id} hasWebsite={!!p.website_url} hasResult={!!presence || !!audit} running={running} /> : null}
            </CardBody>
          </Card>

          {audit ? (
            <>
              <Card>
                <CardHeader title="Personalised audit" description={`Written ${formatDateTime(audit.generated_at)} from ${audit.evidence.pages.length} pages and ${audit.evidence.images_reviewed} images`} />
                <CardBody className="space-y-5">
                  <OverallScore score={p.audit_score} />
                  <p className="text-sm text-navy-800">{audit.summary}</p>
                  <AreaScores areas={audit.areas} />
                </CardBody>
              </Card>
              <Card>
                <CardHeader title="Top fixes" description="The quickest wins to mention in your emails and first call." />
                <CardBody>
                  <TopActions actions={audit.top_actions} />
                </CardBody>
              </Card>
              <details className="group rounded-2xl border border-line/80 bg-surface shadow-card">
                <summary className="cursor-pointer px-6 py-4 font-display text-sm font-bold text-navy-900">Full findings by area</summary>
                <div className="space-y-6 p-4">
                  {AUDIT_AREA_KEYS.map((key) => (
                    <AreaSection key={key} id={`area-${key}`} title={AUDIT_AREA_LABELS[key]} description={AUDIT_AREA_DESCRIPTIONS[key]} area={audit.areas[key]} />
                  ))}
                </div>
              </details>
            </>
          ) : null}

          <Card>
            <CardHeader
              title="Cold email and follow-ups"
              description="Claude drafts them from the audit. Copy each one, or open it in your email app, send it yourself, then press I sent it. The next follow-up is then scheduled."
            />
            <CardBody className="space-y-4">
              {!p.contact_email && emails.length ? <Alert>Add the contact&apos;s email in the details so &quot;Open in email app&quot; fills in the address.</Alert> : null}
              {emails.map((e) => (
                <EmailCard key={`${e.id}-${e.updated_at}`} email={e} to={p.contact_email} today={today} canWrite={ws.canWrite} />
              ))}
              {ws.canWrite && !anySent ? (
                isClaudeConfigured() ? (
                  <EmailDrafter prospectId={p.id} hasDrafts={emails.length > 0} hasAudit={!!audit} />
                ) : (
                  <Alert>Claude is not set up. Add ANTHROPIC_API_KEY to the server settings to draft emails.</Alert>
                )
              ) : null}
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          {ws.canWrite ? (
            <Card>
              <CardHeader title="Pipeline" />
              <CardBody>
                <PipelineForm key={`${p.stage}-${p.next_follow_up_on}`} id={p.id} stage={p.stage} nextFollowUpOn={p.next_follow_up_on} />
              </CardBody>
            </Card>
          ) : null}

          {ws.canWrite && !p.brand_id && p.stage !== "lost" ? (
            <Card>
              <CardHeader title="Won the client?" description="Adds them as a brand so onboarding and the other agents can start." />
              <CardBody>
                <ConvertToBrand id={p.id} guess={guessBrandCategory(p.category)} />
              </CardBody>
            </Card>
          ) : null}

          <Card>
            <CardHeader title="History" />
            <CardBody className="space-y-4">
              {ws.canWrite ? <ActivityForm prospectId={p.id} /> : null}
              {activities.length ? (
                <ol className="space-y-3">
                  {activities.map((a) => (
                    <li key={a.id} className="text-sm">
                      <p className="flex items-center gap-2 text-xs text-muted">
                        <Badge>{ACTIVITY_KIND_LABELS[a.kind]}</Badge>
                        {formatDateTime(a.created_at)}
                      </p>
                      <p className="mt-1 whitespace-pre-wrap text-navy-800">{a.summary}</p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-muted">Nothing yet.</p>
              )}
            </CardBody>
          </Card>

          {ws.canWrite ? (
            <details className="rounded-2xl border border-line/80 bg-surface shadow-card">
              <summary className="cursor-pointer px-6 py-4 font-display text-sm font-bold text-navy-900">Contact and company details</summary>
              <div className="px-6 pb-6">
                <ProspectForm
                  id={p.id}
                  initial={{
                    company_name: p.company_name,
                    website_url: p.website_url ?? "",
                    category: p.category ?? "",
                    city: p.city ?? "",
                    contact_name: p.contact_name ?? "",
                    contact_role: p.contact_role ?? "",
                    contact_email: p.contact_email ?? "",
                    contact_phone: p.contact_phone ?? "",
                    notes: p.notes ?? "",
                  }}
                />
              </div>
            </details>
          ) : null}
        </div>
      </div>
    </>
  );
}
