import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Circle, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrandDataUploads } from "@/lib/services/data-uploads";
import { AGENT_LABELS, agentReadiness, GROUP_LABELS, isAgentKey, type AgentKey, type SourceGroup, type SourceStatus } from "@/lib/domain/data-uploads";
import { formatDate } from "@/lib/domain/format";
import { uuidSchema } from "@/lib/validation/shared";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Data uploads" };

const STATUS: Record<SourceStatus, { label: string; tone: BadgeTone }> = {
  ready: { label: "Uploaded", tone: "green" },
  missing: { label: "Missing", tone: "amber" },
  needs_sku_sheet: { label: "SKU sheet first", tone: "neutral" },
  setup_needed: { label: "Database update needed", tone: "red" },
};

function agentHref(agent: AgentKey, brandId: string, latestRunId: string | null) {
  switch (agent) {
    case "intelligence":
      return `/intelligence?brand=${brandId}`;
    case "listings":
      return "/listings";
    case "pricing":
      return latestRunId ? `/pricing/${latestRunId}` : "/pricing";
    case "audits":
      return `/audits/marketplace/${brandId}`;
    default:
      return `/${agent}/${brandId}`;
  }
}

const GROUPS: SourceGroup[] = ["marketplace", "product", "agent"];

export default async function BrandDataUploadsPage({
  params,
  searchParams,
}: {
  params: Promise<{ brandId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ brandId }, sp] = await Promise.all([params, searchParams]);
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const focus = isAgentKey(sp.agent) ? sp.agent : null;
  const ws = await requireWorkspace();
  const data = await getBrandDataUploads(await createClient(), ws, brandId);
  if (!data) notFound();
  const { brand, rows, latestRunId, ready, total } = data;
  const agents = agentReadiness(rows);
  const setupNeeded = rows.some((r) => r.status === "setup_needed");

  return (
    <>
      <Link href={focus ? `/uploads?agent=${focus}` : "/uploads"} className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Data uploads
      </Link>

      <PageHeader
        eyebrow="Data uploads"
        title={brand.name}
        description="Every file ElevanX uses for this brand. Upload each one once, on the page its button opens, and every agent that needs it reads it from there."
      >
        <HeroStats
          items={[
            { label: "Files ready", value: `${ready} of ${total}` },
            { label: "Agents with all their files", value: `${agents.filter((a) => a.total > 0 && a.ready === a.total).length} of ${agents.filter((a) => a.total > 0).length}` },
          ]}
        />
      </PageHeader>

      {focus ? (
        <Alert tone="info" className="mb-6">
          The files {AGENT_LABELS[focus]} uses are highlighted below.{" "}
          <Link href={`/uploads/${brand.id}`} className="font-semibold underline">
            Show all
          </Link>
        </Alert>
      ) : null}
      {setupNeeded ? (
        <Alert tone="error" className="mb-6">
          Some agents&apos; database updates haven&apos;t been run yet (rows marked &ldquo;Database update needed&rdquo;). Run that agent&apos;s 4-step SQL file from supabase/sql-editor in the Supabase SQL editor, then reload.
        </Alert>
      ) : null}

      <Card className="mb-6">
        <CardHeader title="What each agent has" description="Files each agent needs for this brand. Optional files make the results better but aren't required." />
        <ul className="grid gap-px bg-line/60 sm:grid-cols-2 xl:grid-cols-5">
          {agents.map((a) => {
            const complete = a.total > 0 && a.ready === a.total;
            return (
              <li key={a.agent} className={cn("bg-surface px-5 py-4", focus === a.agent && "bg-brand-50")}>
                <Link href={agentHref(a.agent, brand.id, latestRunId)} className="font-display text-sm font-bold text-navy-900 hover:text-brand-600">
                  {a.label}
                </Link>
                <p className="mt-1 flex items-center gap-1.5 text-xs">
                  {complete ? <CheckCircle2 className="size-3.5 text-emerald-600" aria-hidden /> : <Circle className="size-3.5 text-amber-500" aria-hidden />}
                  <span className={complete ? "text-emerald-700" : "text-muted"}>
                    {a.total === 0 ? "Optional files only" : complete ? "All files in" : `Missing: ${a.missing.join(", ")}`}
                  </span>
                </p>
              </li>
            );
          })}
        </ul>
      </Card>

      {GROUPS.map((group) => (
        <Card key={group} className="mb-6">
          <CardHeader title={GROUP_LABELS[group].title} description={GROUP_LABELS[group].description} />
          <ul className="divide-y divide-line">
            {rows
              .filter((r) => r.group === group)
              .map((r) => {
                const highlighted = focus !== null && r.usedBy.includes(focus);
                return (
                  <li
                    key={r.key}
                    className={cn("flex flex-wrap items-start justify-between gap-4 px-6 py-4", highlighted && "bg-brand-50/70", focus && !highlighted && "opacity-60")}
                  >
                    <div className="min-w-0 flex-1 basis-80">
                      <p className="flex flex-wrap items-center gap-2 font-medium text-navy-900">
                        {r.title}
                        {r.optional ? <span className="text-xs font-normal text-muted">(optional)</span> : null}
                        <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                      </p>
                      <p className="mt-1 text-sm text-muted">{r.file}</p>
                      <p className="mt-1 text-xs text-muted">
                        Used by: {r.usedBy.map((a) => AGENT_LABELS[a]).join(", ")}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-2 text-right">
                      {ws.canWrite && r.status !== "setup_needed" ? (
                        <ButtonLink href={r.href} size="sm" variant={r.status === "ready" ? "secondary" : "primary"}>
                          <Upload className="size-4" aria-hidden /> {r.linkLabel}
                        </ButtonLink>
                      ) : null}
                      <span className="text-xs text-muted">
                        {r.detail}
                        {r.lastAt ? ` · last ${formatDate(r.lastAt)}` : ""}
                      </span>
                    </div>
                  </li>
                );
              })}
          </ul>
        </Card>
      ))}
    </>
  );
}
