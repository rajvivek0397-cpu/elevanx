import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, Calculator, FileSearch } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { RatesNote } from "@/components/pricing/rates-note";
import { PricingSheetUploader } from "@/components/pricing/pricing-sheet-uploader";
import { ReportButton } from "@/components/pricing/report-button";
import { MarginValue, POSITION_TONE, rs } from "@/components/pricing/format";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getPricingRun } from "@/lib/services/pricing";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { formatDateTime, formatNumber, normalizeSku } from "@/lib/domain/format";
import { POSITION_LABELS } from "@/lib/domain/pricing";
import type { PositioningReport } from "@/lib/ai/pricing";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Pricing" };
// Writing the report runs as a Server Action on this page: allow time for one Claude call.
export const maxDuration = 120;

const ACTION_LABELS: Record<PositioningReport["sku_actions"][number]["action"], string> = {
  raise_price: "Raise price",
  lower_price: "Lower price",
  keep_price: "Keep price",
  cut_costs: "Cut costs",
  add_data: "Add data",
  review: "Review",
};
const STANCE_LABELS: Record<PositioningReport["positioning"]["stance"], string> = {
  premium: "Premium",
  mid_market: "Mid-market",
  value: "Value",
  mixed: "Mixed",
  unclear: "Not enough data",
};

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="text-sm font-semibold text-navy-900">{title}</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-navy-800">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

export default async function PricingRunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  if (!uuidSchema.safeParse(runId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getPricingRun(await createClient(), ws, runId);
  if (!data) notFound();
  const { run, rows, settings, summary, report } = data;
  const target = settings.targetMarginPct;
  const skuToItem = new Map(rows.map((r) => [r.pricing.sku.toUpperCase(), r.itemId]));

  return (
    <>
      <Link href="/pricing" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Pricing & market
      </Link>

      <PageHeader
        eyebrow="Pricing & market"
        title={run.brands?.name ?? "Brand"}
        description={`${run.file_name} · analysed ${formatDateTime(run.created_at)} · target margin ${target}%`}
        actions={
          <>
            <ButtonLink href={`/intelligence/${run.id}`} variant="secondary">
              <FileSearch className="size-4" aria-hidden /> Product analysis
            </ButtonLink>
            <ButtonLink href="/pricing/fees" variant="secondary">
              <Calculator className="size-4" aria-hidden /> Fee tables
            </ButtonLink>
          </>
        }
      >
        <HeroStats
          items={[
            { label: "SKUs", value: formatNumber(summary.skuCount) },
            { label: "With costs", value: formatNumber(summary.withCost) },
            { label: "With competitor prices", value: formatNumber(summary.withCompetitors) },
            { label: "Loss-making (Amazon)", value: formatNumber(summary.lossMaking.amazon) },
          ]}
        />
      </PageHeader>

      <RatesNote settings={settings} />

      <Card className="mb-6">
        <CardHeader
          title="Every SKU"
          description={`Margin is profit after GST, marketplace fees and costs, as a share of the selling price. Green meets the ${target}% target, amber is below it, red loses money. Open a SKU for the full breakdown.`}
        />
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">SKU</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Price</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Cost</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Amazon margin</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Flipkart margin</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Market median</th>
                <th scope="col" className="px-4 py-3 font-medium">Position</th>
                <th scope="col" className="px-4 py-3 text-right font-medium">Recommended</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map(({ itemId, pricing: p }) => {
                const a = p.channels.amazon;
                const f = p.channels.flipkart;
                const stats = a.competitors ?? f.competitors;
                const position = a.position ?? f.position;
                const rec = a.recommendation;
                const cost = p.costs ? p.costs.unitCost + p.costs.packagingCost + p.costs.otherCost : null;
                return (
                  <tr key={itemId} className="align-top hover:bg-canvas/60">
                    <td className="max-w-[280px] px-4 py-3">
                      <Link href={`/pricing/${run.id}/${itemId}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {p.sku}
                      </Link>
                      <p className="truncate text-xs text-muted" title={p.name}>
                        {p.name}
                      </p>
                      {p.flags.length ? (
                        <p className="mt-1 inline-flex items-center gap-1 text-xs text-amber-700" title={p.flags.join("\n")}>
                          <AlertTriangle className="size-3" aria-hidden /> {p.flags.length} check{p.flags.length === 1 ? "" : "s"}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {rs(p.sellingPrice)}
                      {p.mrp ? <span className="block text-xs text-muted">MRP {rs(p.mrp)}</span> : null}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{cost === null ? <span className="text-amber-700">Missing</span> : rs(cost)}</td>
                    <td className="px-4 py-3 text-right">
                      <MarginValue pct={a.current?.marginPct} target={target} />
                      {a.current ? <span className="block text-xs text-muted tabular-nums">{rs(a.current.profit)} / unit</span> : null}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <MarginValue pct={f.current?.marginPct} target={target} />
                      {f.current ? <span className="block text-xs text-muted tabular-nums">{rs(f.current.profit)} / unit</span> : null}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {stats ? (
                        <>
                          {rs(stats.median)}
                          <span className="block text-xs text-muted">
                            {stats.count} price{stats.count === 1 ? "" : "s"}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">{position ? <Badge tone={POSITION_TONE[position]}>{POSITION_LABELS[position]}</Badge> : <span className="text-muted">—</span>}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {rec.price !== null ? (
                        <>
                          <span className="font-semibold">{rs(rec.price)}</span>
                          <span className="block text-xs text-muted">{rec.action === "keep" ? "Keep" : rec.action === "raise" ? "Raise" : rec.action === "lower" ? "Lower" : ""}</span>
                        </>
                      ) : (
                        <span className="text-xs text-muted">{rec.status === "unreachable" ? "Target not reachable" : "Add cost"}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-6 py-3 text-xs text-muted">Recommended prices are for Amazon.in; open a SKU to see Flipkart. Shipping is estimated for the {settings.zone} zone.</p>
      </Card>

      {ws.canWrite ? (
        <Card id="upload" className="mb-6 scroll-mt-6">
          <CardHeader title="Add costs and competitor prices from a sheet" description="Or open a SKU to type them in one by one." />
          <CardBody>
            <PricingSheetUploader runId={run.id} skus={rows.map((r) => normalizeSku(r.pricing.sku))} />
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="Competitive positioning report"
          description="Claude reads the numbers above and explains them. It doesn't calculate prices or margins itself."
          action={report ? <Badge tone={report.stale ? "amber" : "green"}>{report.stale ? "Numbers changed since this report" : `Written ${formatDateTime(report.updatedAt)}`}</Badge> : null}
        />
        <CardBody className="space-y-6">
          {report ? (
            <>
              <div>
                <p className="font-display text-lg font-bold text-navy-900">{report.content.headline}</p>
                <p className="mt-2 text-sm text-navy-800">
                  <Badge tone="navy">{STANCE_LABELS[report.content.positioning.stance]}</Badge> <span className="ml-1">{report.content.positioning.explanation}</span>
                </p>
              </div>
              <List title="Key findings" items={report.content.summary} />
              {report.content.sku_actions.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">SKUs to act on</h3>
                  <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                    {report.content.sku_actions.map((s) => {
                      const itemId = skuToItem.get(s.sku.toUpperCase());
                      return (
                        <li key={s.sku} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                          <Badge tone={s.action === "raise_price" || s.action === "keep_price" ? "green" : s.action === "add_data" ? "neutral" : "amber"}>{ACTION_LABELS[s.action]}</Badge>
                          <div className="min-w-0 flex-1">
                            {itemId ? (
                              <Link href={`/pricing/${run.id}/${itemId}`} className="font-medium text-brand-600 hover:text-brand-700">
                                {s.sku}
                              </Link>
                            ) : (
                              <span className="font-medium">{s.sku}</span>
                            )}
                            <p className="text-navy-800">{s.note}</p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}
              <div className="grid gap-6 md:grid-cols-3">
                <List title="Opportunities" items={report.content.opportunities} />
                <List title="Risks" items={report.content.risks} />
                <List title="Missing data" items={report.content.data_gaps} />
              </div>
              <p className="text-xs text-muted">Written by {report.model ?? "Claude"}. Check the numbers on each SKU page before changing live prices.</p>
            </>
          ) : (
            <p className="text-sm text-muted">No report yet. Add unit costs and some competitor prices first for a useful report.</p>
          )}
          {ws.canWrite ? (
            isClaudeConfigured() ? (
              <ReportButton runId={run.id} hasReport={Boolean(report)} stale={report?.stale ?? false} />
            ) : (
              <p className="text-sm text-amber-700">AI report is off: add ANTHROPIC_API_KEY on the server. Margins and recommended prices above still work.</p>
            )
          ) : null}
        </CardBody>
      </Card>
    </>
  );
}
