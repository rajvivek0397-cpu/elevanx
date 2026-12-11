import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, IndianRupee, Lightbulb, ListOrdered, PenLine, Sparkles, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { AiRunner } from "@/components/intelligence/ai-runner";
import { RunStatusBadge, scoreTone } from "@/components/intelligence/score";
import { SkuTable, type SkuRow } from "@/components/intelligence/sku-table";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getIntelligenceRun } from "@/lib/services/product-intelligence";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { ISSUE_INFO, attributeLabel } from "@/lib/domain/product-intelligence";
import { formatDateTime, formatINR, formatNumber } from "@/lib/domain/format";
import { uuidSchema } from "@/lib/validation/shared";
import { cn } from "@/lib/cn";

export const metadata: Metadata = { title: "Product analysis" };
// The AI step's Server Action runs on this page: allow time for one Claude call.
export const maxDuration = 120;

const IMPACT_TONE = { high: "red", medium: "amber", low: "neutral" } as const;
const SEVERITY_TONE = { critical: "red", warning: "amber", info: "neutral" } as const;
const SEVERITY_LABEL = { critical: "Urgent", warning: "Fix", info: "Consider" } as const;

export default async function IntelligenceRunPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ws = await requireWorkspace();
  const run = await getIntelligenceRun(await createClient(), ws, id);
  if (!run) notFound();

  const { summary, insights } = run;
  const pendingAi = run.items.filter((i) => !i.ai).length;
  const claudeReady = isClaudeConfigured();

  const rows: SkuRow[] = run.items.map((i) => ({
    id: i.id,
    line: i.line,
    sku: i.sku,
    name: i.name,
    readiness: i.readiness,
    completeness: i.completeness,
    missing: i.missing.map(attributeLabel),
    issues: i.issues.map((x) => ({ severity: x.severity, title: ISSUE_INFO[x.code]?.title ?? x.code, message: x.message })),
    ai: i.ai
      ? {
          category: i.ai.marketplace_category,
          type: i.ai.product_type,
          opportunity: i.ai.opportunity,
          priority: i.ai.priority,
          inferred: i.ai.inferred_attributes.map((a) => `${a.attribute}: ${a.value}`),
          relevantMissing: i.ai.relevant_missing.map(attributeLabel),
        }
      : null,
  }));

  const aiCategories = new Map<string, number>();
  for (const i of run.items) {
    const top = i.ai?.marketplace_category?.split(">").slice(0, 2).map((s) => s.trim()).join(" › ");
    if (top) aiCategories.set(top, (aiCategories.get(top) ?? 0) + 1);
  }
  const categoryList = aiCategories.size
    ? [...aiCategories.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 12)
    : summary.categories.slice(0, 12);
  const maxCategory = Math.max(1, ...categoryList.map((c) => c.count));
  const maxBand = Math.max(1, ...summary.pricing.bands.map((b) => b.count));

  return (
    <>
      <Link href={`/intelligence?brand=${run.brand_id}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Product intelligence
      </Link>

      <PageHeader
        eyebrow="Product intelligence"
        title={
          <span className="flex flex-wrap items-center gap-3">
            {run.brands?.name ?? "Brand"}
            <RunStatusBadge status={run.status} />
          </span>
        }
        description={`${run.file_name} · analysed ${formatDateTime(run.created_at)}${summary.skippedRows ? ` · ${summary.skippedRows} empty rows skipped` : ""}`}
        actions={
          <>
            {ws.canWrite ? (
              <ButtonLink href={`/intelligence/new?brand=${run.brand_id}`} variant="secondary">
                <Upload className="size-4" aria-hidden /> Analyse a new sheet
              </ButtonLink>
            ) : null}
            <ButtonLink href={`/pricing/${run.id}`} variant="secondary">
              <IndianRupee className="size-4" aria-hidden /> Pricing
            </ButtonLink>
            <ButtonLink href={`/listings/${run.id}`}>
              <PenLine className="size-4" aria-hidden /> Write listings
            </ButtonLink>
          </>
        }
      >
        <HeroStats
          items={[
            { label: "SKUs analysed", value: formatNumber(summary.skuCount) },
            { label: "Avg readiness", value: `${summary.averageReadiness}/100` },
            { label: "Ready to list", value: formatNumber(summary.readyToList) },
            { label: "Urgent fixes", value: formatNumber(summary.critical) },
          ]}
        />
      </PageHeader>

      {/* AI findings */}
      <Card className="mb-6">
        <CardHeader
          title={
            <span className="inline-flex items-center gap-2">
              <Sparkles className="size-4 text-brand-500" aria-hidden /> AI opportunities
            </span>
          }
          description={insights ? `Written by Claude from the checks below${run.ai_model ? ` (${run.ai_model})` : ""}` : "Claude categorises every SKU, then turns the results into opportunities."}
        />
        <CardBody>
          {insights ? (
            <div className="space-y-6">
              <p className="max-w-3xl text-base text-navy-800">{insights.overview}</p>
              <div className="grid gap-4 md:grid-cols-2">
                {insights.opportunities.map((o, idx) => (
                  <div key={idx} className="rounded-2xl border border-line/80 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="flex items-start gap-2 font-semibold text-navy-900">
                        <Lightbulb className="mt-0.5 size-4 shrink-0 text-brand-500" aria-hidden />
                        {o.title}
                      </p>
                      <Badge tone={IMPACT_TONE[o.impact]}>{o.impact} impact</Badge>
                    </div>
                    <p className="mt-2 text-sm text-slate-700">{o.detail}</p>
                    {o.skus.length ? <p className="mt-2 truncate font-mono text-xs text-muted">e.g. {o.skus.slice(0, 6).join(", ")}</p> : null}
                  </div>
                ))}
              </div>
              <div className="grid gap-6 md:grid-cols-2">
                <div>
                  <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy-900">
                    <ListOrdered className="size-4 text-brand-500" aria-hidden /> Next steps
                  </p>
                  <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-700">
                    {insights.next_steps.map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ol>
                </div>
                {insights.category_gaps.length ? (
                  <div>
                    <p className="mb-2 text-sm font-semibold text-navy-900">Possible range gaps</p>
                    <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-700">
                      {insights.category_gaps.map((g, idx) => (
                        <li key={idx}>{g}</li>
                      ))}
                    </ul>
                    <p className="mt-2 text-xs text-muted">Ideas to validate with the brand and market data, not demand figures.</p>
                  </div>
                ) : null}
              </div>
            </div>
          ) : claudeReady ? (
            <div className="space-y-4">
              <p className="max-w-3xl text-sm text-muted">
                Uses a fast, low-cost model for {formatNumber(summary.skuCount)} SKUs in batches, then one deeper pass for the catalogue summary. Products unchanged since an
                earlier analysis of this brand reuse their earlier results at no cost.
              </p>
              <AiRunner runId={run.id} total={run.items.length} pending={pendingAi} failedMessage={run.status === "failed" ? run.ai_error : null} canWrite={ws.canWrite} />
            </div>
          ) : (
            <Alert tone="info">
              <strong className="font-semibold">AI analysis is switched off.</strong> Add <code>ANTHROPIC_API_KEY</code> to the server&apos;s environment settings to turn it
              on. The rule-based results below don&apos;t need it.
            </Alert>
          )}
        </CardBody>
      </Card>

      <div className="mb-6 grid gap-6 lg:grid-cols-5">
        {/* Top fixes */}
        <Card className="lg:col-span-3">
          <CardHeader title="Top fixes" description="Problems found by the rule checks, most urgent first" />
          {summary.issues.length ? (
            <ul className="divide-y divide-line">
              {summary.issues.map((i) => (
                <li key={i.code} className="flex items-start gap-4 px-6 py-3.5">
                  <span className="w-12 shrink-0 text-right font-display text-xl font-extrabold tabular-nums text-navy-900">{formatNumber(i.count)}</span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-navy-900">
                      {i.title} <Badge tone={SEVERITY_TONE[i.severity]}>{SEVERITY_LABEL[i.severity]}</Badge>
                    </p>
                    <p className="mt-0.5 text-sm text-muted">{i.fix}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-6 py-8 text-sm text-muted">No problems found by the rule checks.</p>
          )}
        </Card>

        {/* Attribute coverage */}
        <Card className="lg:col-span-2">
          <CardHeader title="Details coverage" description="Share of SKUs that have each detail" />
          <CardBody className="space-y-2.5">
            {[...summary.coverage]
              .sort((a, b) => a.percent - b.percent)
              .map((c) => (
                <div key={c.key}>
                  <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-navy-900">
                      {c.label}
                      {c.importance === "required" ? <span className="ml-1 text-muted">· needed to list</span> : null}
                    </span>
                    <span className="tabular-nums text-muted">{c.inSheet ? `${c.percent}%` : "No column"}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={cn(
                        "h-full rounded-full",
                        scoreTone(c.percent) === "green" ? "bg-emerald-500" : scoreTone(c.percent) === "amber" ? "bg-amber-500" : "bg-red-500",
                      )}
                      style={{ width: `${c.percent}%` }}
                    />
                  </div>
                </div>
              ))}
          </CardBody>
        </Card>
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={aiCategories.size ? "Marketplace categories (AI)" : "Categories in the sheet"} description="Number of SKUs" />
          <CardBody className="space-y-2">
            {categoryList.map((c) => (
              <div key={c.name} className="grid grid-cols-[1fr_auto] items-center gap-3 text-sm">
                <div className="min-w-0">
                  <p className="truncate">{c.name}</p>
                  <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-navy-700" style={{ width: `${(c.count / maxCategory) * 100}%` }} />
                  </div>
                </div>
                <span className="tabular-nums text-muted">{c.count}</span>
              </div>
            ))}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Pricing"
            description={
              summary.pricing.priced
                ? `${summary.pricing.priced} SKUs priced · median ${formatINR(summary.pricing.medianPrice ?? 0)}${summary.pricing.averageDiscount !== null ? ` · average discount ${summary.pricing.averageDiscount}%` : ""}`
                : "No selling prices in the sheet"
            }
          />
          <CardBody className="space-y-2">
            {summary.pricing.priced ? (
              <>
                {summary.pricing.bands.map((b) => (
                  <div key={b.label} className="grid grid-cols-[110px_1fr_auto] items-center gap-3 text-sm">
                    <span className="text-muted">{b.label}</span>
                    <div className="h-2 rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-brand-500" style={{ width: `${(b.count / maxBand) * 100}%` }} />
                    </div>
                    <span className="tabular-nums text-muted">{b.count}</span>
                  </div>
                ))}
                <p className="pt-2 text-xs text-muted">
                  Range {formatINR(summary.pricing.minPrice ?? 0)} to {formatINR(summary.pricing.maxPrice ?? 0)}.
                </p>
              </>
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted">
                <AlertTriangle className="size-4" aria-hidden /> Add MRP and selling price columns to see pricing.
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Every SKU" description="Lowest readiness first. Click a row for missing details, problems and the AI note." />
        <SkuTable rows={rows} />
      </Card>
    </>
  );
}
