import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Circle, CircleDashed, CircleMinus, ExternalLink, Mail, MessageCircle } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { BrandStatusSelect } from "@/components/brands/status-select";
import { CompanyForm } from "@/components/client-onboarding/company-form";
import { AccountsPanel } from "@/components/client-onboarding/accounts-panel";
import { ClientRequestButton, CopyButton, NotNeededToggle, WorkspaceButton } from "@/components/client-onboarding/onboarding-actions";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { loadBrandOnboarding } from "@/lib/services/client-onboarding";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { MARKETPLACE_LABELS, outstandingRequests, type ItemStatus, type SkippableItem } from "@/lib/domain/client-onboarding";
import type { ClientRequest } from "@/lib/ai/client-onboarding";
import { formatDateTime } from "@/lib/domain/format";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Client onboarding" };
// Writing the client request runs as a Server Action on this page: allow time for one Claude call.
export const maxDuration = 120;

const STATUS: Record<ItemStatus, { label: string; tone: BadgeTone; icon: typeof Circle; color: string }> = {
  done: { label: "Done", tone: "green", icon: CheckCircle2, color: "text-green-600" },
  partial: { label: "Partly in", tone: "amber", icon: CircleDashed, color: "text-amber-500" },
  missing: { label: "Missing", tone: "red", icon: Circle, color: "text-slate-300" },
  not_needed: { label: "Not needed", tone: "neutral", icon: CircleMinus, color: "text-slate-400" },
};

const STAGE: Record<ClientRequest["stage"], { label: string; tone: BadgeTone }> = {
  just_started: { label: "Just started", tone: "neutral" },
  collecting: { label: "Collecting data", tone: "amber" },
  almost_ready: { label: "Almost ready", tone: "blue" },
  ready: { label: "Ready", tone: "green" },
};

export default async function BrandOnboardingPage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const ws = await requireWorkspace();
  const data = await loadBrandOnboarding(await createClient(), ws, brandId);
  if (!data) notFound();
  const { inputs, checklist, progress, request, brandStatus } = data;
  const { brand, profile } = inputs;
  const outstanding = outstandingRequests(checklist);
  const done = checklist.filter((i) => i.status === "done" || i.status === "not_needed").length;
  const contactMissing = !brand.contact_name || !(brand.contact_email || brand.contact_phone);

  return (
    <>
      <Link href="/client-onboarding" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Client onboarding
      </Link>

      <PageHeader
        eyebrow="Client onboarding"
        title={brand.name}
        description={`${brand.category}${inputs.targetMarketplaces.length ? ` · ${inputs.targetMarketplaces.map((m) => MARKETPLACE_LABELS[m]).join(", ")}` : ""}`}
        actions={
          <>
            <ButtonLink href={`/uploads/${brand.id}`}>Data uploads</ButtonLink>
            <ButtonLink href={`/brands/${brand.id}`} variant="secondary">
              Brand profile
            </ButtonLink>
          </>
        }
      >
        <HeroStats
          items={[
            { label: "Onboarding", value: `${progress}%` },
            { label: "Checklist", value: `${done} / ${checklist.length}` },
            { label: "Items to ask for", value: outstanding.length },
            { label: "Workspace", value: profile.workspace_created_at ? "Ready" : "Not yet" },
          ]}
        />
      </PageHeader>

      {!data.hasProfile ? (
        <Alert tone="info" className="mb-6">
          Start with the company and brand details below, then set up the workspace. The rest of the checklist fills itself in as files are uploaded in the other agents.
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <Card>
            <CardHeader title="Onboarding checklist" description="Worked out from what is already in ElevanX. Each item opens the page where that data goes." />
            <ul className="divide-y divide-line">
              {checklist.map((item) => {
                const s = STATUS[item.status];
                const Icon = s.icon;
                return (
                  <li key={item.key} className="flex flex-wrap items-start gap-3 px-6 py-4">
                    <Icon className={`mt-0.5 size-5 shrink-0 ${s.color}`} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-navy-900">
                        {item.title}
                        <Badge tone={s.tone}>{s.label}</Badge>
                      </p>
                      <p className="mt-0.5 text-sm text-muted">{item.detail}</p>
                      {item.missing.length ? (
                        <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-sm text-navy-800">
                          {item.missing.map((m) => (
                            <li key={m}>{m}</li>
                          ))}
                        </ul>
                      ) : null}
                      <p className="mt-1 text-xs text-muted">Used by: {item.usedBy}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5">
                      {item.status !== "not_needed" && item.key !== "workspace" ? (
                        <ButtonLink href={item.href} size="sm" variant={item.status === "done" ? "ghost" : "secondary"}>
                          {item.linkLabel}
                        </ButtonLink>
                      ) : null}
                      {item.skippable && ws.canWrite ? <NotNeededToggle brandId={brand.id} item={item.key as SkippableItem} notNeeded={item.status === "not_needed"} /> : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card id="company">
            <CardHeader title="Company and brand details" description="What every marketplace registration and listing needs. Shared with the other agents." />
            <CardBody>
              {contactMissing ? (
                <Alert tone="info" className="mb-5">
                  The main contact person is kept on the brand itself.{" "}
                  <Link href={`/brands/${brand.id}/edit`} className="font-semibold underline">
                    Add the contact on the brand
                  </Link>
                  .
                </Alert>
              ) : null}
              {ws.canWrite ? (
                <CompanyForm brandId={brand.id} profile={profile} targets={inputs.targetMarketplaces} />
              ) : (
                <p className="text-sm text-muted">Your role is read-only.</p>
              )}
            </CardBody>
          </Card>

          <Card id="accounts">
            <CardHeader title="Marketplace accounts" description="Seller IDs and who manages each account. ElevanX never stores passwords." />
            <CardBody>
              <AccountsPanel brandId={brand.id} accounts={inputs.accounts} targets={inputs.targetMarketplaces} canWrite={ws.canWrite} />
            </CardBody>
          </Card>
        </div>

        <div className="space-y-6">
          <Card id="workspace">
            <CardHeader title="Brand workspace" />
            <CardBody className="space-y-4">
              <p className="text-sm text-navy-800">
                {profile.workspace_created_at
                  ? `Set up ${formatDateTime(profile.workspace_created_at)}. Run it again to add tasks for any new gaps; existing tasks are not repeated.`
                  : "Adds an onboarding task to the brand for every open item, saves the brand's marketplaces for the other agents and moves the brand to In progress."}
              </p>
              {ws.canWrite ? <WorkspaceButton brandId={brand.id} ready={Boolean(profile.workspace_created_at)} /> : null}
              <div className="border-t border-line pt-4">
                <BrandStatusSelect brandId={brand.id} status={brandStatus} disabled={!ws.canWrite} />
                {progress === 100 && brandStatus !== "completed" ? <p className="mt-2 text-xs text-green-700">Everything is in: you can mark the brand as Onboarded.</p> : null}
              </div>
              <Link href={`/brands/${brand.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
                Open the brand&apos;s tasks <ExternalLink className="size-3.5" aria-hidden />
              </Link>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Request to the client"
              description="Claude writes it from the checklist: only what is still missing."
              action={request ? <Badge tone={request.stale ? "amber" : "green"}>{request.stale ? "Checklist changed" : "Up to date"}</Badge> : null}
            />
            <CardBody className="space-y-5">
              {request ? (
                <>
                  <div>
                    <p className="font-semibold text-navy-900">{request.content.headline}</p>
                    <p className="mt-1.5">
                      <Badge tone={STAGE[request.content.stage].tone}>{STAGE[request.content.stage].label}</Badge>
                    </p>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-navy-900">
                        <Mail className="size-4 text-muted" aria-hidden /> Email
                      </h3>
                      <CopyButton text={`Subject: ${request.content.email_subject}\n\n${request.content.email_body}`} />
                    </div>
                    <p className="text-sm font-medium text-navy-800">Subject: {request.content.email_subject}</p>
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-canvas p-3 font-sans text-sm text-navy-800">{request.content.email_body}</pre>
                    {brand.contact_email ? (
                      <a
                        href={`mailto:${brand.contact_email}?subject=${encodeURIComponent(request.content.email_subject)}&body=${encodeURIComponent(request.content.email_body)}`}
                        className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700"
                      >
                        Open in my email app <ExternalLink className="size-3.5" aria-hidden />
                      </a>
                    ) : null}
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-navy-900">
                        <MessageCircle className="size-4 text-muted" aria-hidden /> WhatsApp
                      </h3>
                      <CopyButton text={request.content.whatsapp} />
                    </div>
                    <pre className="whitespace-pre-wrap rounded-xl bg-canvas p-3 font-sans text-sm text-navy-800">{request.content.whatsapp}</pre>
                  </div>
                  {request.content.team_next_steps.length ? (
                    <div>
                      <h3 className="text-sm font-semibold text-navy-900">Next steps for the team</h3>
                      <ul className="mt-1.5 list-disc space-y-1 pl-5 text-sm text-navy-800">
                        {request.content.team_next_steps.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <p className="text-xs text-muted">
                    {request.model ? `Written by ${request.model}. ` : ""}Nothing is sent automatically: check it, then send it yourself.
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted">No message yet. {outstanding.length ? `${outstanding.length} items to ask for.` : "Nothing is outstanding."}</p>
              )}
              {ws.canWrite ? (
                isClaudeConfigured() ? (
                  <ClientRequestButton brandId={brand.id} hasRequest={Boolean(request)} stale={request?.stale ?? false} />
                ) : (
                  <Alert tone="info">Claude is switched off: set ANTHROPIC_API_KEY on the server to write the message. The checklist above works without it.</Alert>
                )
              ) : null}
            </CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
