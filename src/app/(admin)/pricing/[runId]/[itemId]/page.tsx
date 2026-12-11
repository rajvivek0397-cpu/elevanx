import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { RatesNote } from "@/components/pricing/rates-note";
import { CompetitorForm, CostForm, DeleteCompetitorButton } from "@/components/pricing/sku-forms";
import { MarginValue, POSITION_TONE, rs } from "@/components/pricing/format";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getPricingItem } from "@/lib/services/pricing";
import { formatDate } from "@/lib/domain/format";
import { COMPETITOR_MARKETPLACE_LABELS, MARKETPLACE_LABELS, MARKETPLACES, POSITION_LABELS, ZONE_LABELS, type Breakdown, type ChannelResult } from "@/lib/domain/pricing";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "SKU pricing" };

function BreakdownTable({ b, label }: { b: Breakdown; label: string }) {
  const rows: [string, number, string?][] = [
    ["Selling price (incl. GST)", b.price],
    [`GST to the government (${b.gstPct}%)`, -b.outputGst],
    [`Commission (${b.commissionPct}%)`, -b.commission],
    ["Closing / fixed fee", -b.fixedFee],
    ...(b.collectionFee ? ([["Collection fee", -b.collectionFee]] as [string, number][]) : []),
    ["Shipping fee", -b.shippingFee],
    ["Product, packaging and other costs", -b.costs],
  ];
  return (
    <table className="w-full text-sm">
      <caption className="pb-2 text-left text-xs font-semibold uppercase tracking-wide text-muted">{label}</caption>
      <tbody className="divide-y divide-line">
        {rows.map(([k, v]) => (
          <tr key={k}>
            <td className="py-1.5 text-navy-800">{k}</td>
            <td className="whitespace-nowrap py-1.5 text-right tabular-nums">{v < 0 ? `− ${rs(-v)}` : rs(v)}</td>
          </tr>
        ))}
        <tr className="font-semibold">
          <td className="py-2">Profit per unit</td>
          <td className={`py-2 text-right tabular-nums ${b.profit < 0 ? "text-red-700" : "text-navy-900"}`}>{rs(b.profit)}</td>
        </tr>
        <tr className="text-xs text-muted">
          <td className="py-1">GST on fees ({rs(b.feeGst)}) · bank payout per unit after fees, fee GST, TCS and TDS</td>
          <td className="py-1 text-right tabular-nums">{rs(b.payout)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function ChannelCard({ c, target }: { c: ChannelResult; target: number }) {
  const rec = c.recommendation;
  return (
    <Card>
      <CardHeader
        title={MARKETPLACE_LABELS[c.marketplace]}
        description={c.current ? <>Margin now: <MarginValue pct={c.current.marginPct} target={target} /></> : "Add the unit cost to see the margin."}
        action={c.position ? <Badge tone={POSITION_TONE[c.position]}>{POSITION_LABELS[c.position]}</Badge> : null}
      />
      <CardBody className="space-y-5">
        <div className="rounded-xl border border-brand-200/70 bg-brand-50/60 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">Recommended selling price</p>
          <p className="mt-1 font-display text-2xl font-extrabold text-navy-900">{rec.price !== null ? rs(rec.price) : "—"}</p>
          {c.atRecommended ? (
            <p className="text-sm text-navy-800">
              Margin there: <MarginValue pct={c.atRecommended.marginPct} target={target} /> · {rs(c.atRecommended.profit)} per unit
            </p>
          ) : null}
          <p className="mt-2 text-sm text-navy-800">{rec.reason}</p>
          {rec.breakEven !== null ? (
            <p className="mt-1 text-xs text-muted">
              Break-even about {rs(rec.breakEven)} · lowest price for {target}% margin {rs(rec.targetPrice)}
            </p>
          ) : null}
        </div>
        {c.competitors ? (
          <p className="text-sm text-navy-800">
            Competitors{c.competitors.scope === "all" ? " (all sources)" : ""}: {c.competitors.count} price{c.competitors.count === 1 ? "" : "s"}, from {rs(c.competitors.min)} to {rs(c.competitors.max)}, median{" "}
            {rs(c.competitors.median)}
            {c.gapPct !== null ? ` · you are ${Math.abs(c.gapPct)}% ${c.gapPct >= 0 ? "above" : "below"} the median` : ""}.
          </p>
        ) : (
          <p className="text-sm text-muted">No competitor prices yet.</p>
        )}
        {c.notes.length ? (
          <ul className="space-y-1 text-sm text-amber-800">
            {c.notes.map((n) => (
              <li key={n} className="flex gap-1.5">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {n}
              </li>
            ))}
          </ul>
        ) : null}
        {c.current ? <BreakdownTable b={c.current} label="At the current price" /> : null}
      </CardBody>
    </Card>
  );
}

export default async function PricingItemPage({ params }: { params: Promise<{ runId: string; itemId: string }> }) {
  const { runId, itemId } = await params;
  if (!uuidSchema.safeParse(runId).success || !uuidSchema.safeParse(itemId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getPricingItem(await createClient(), ws, runId, itemId);
  if (!data) notFound();
  const { run, pricing: p, settings, costs, competitors, position, sku } = data;
  const href = (id: string) => `/pricing/${runId}/${id}`;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <Link href={`/pricing/${runId}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
          <ArrowLeft className="size-4" aria-hidden /> All SKUs for {run.brands?.name ?? "this brand"}
        </Link>
        <nav className="flex items-center gap-2 text-sm" aria-label="SKU navigation">
          {position.prev ? (
            <Link href={href(position.prev)} className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 font-medium hover:bg-canvas">
              <ChevronLeft className="size-4" aria-hidden /> Previous
            </Link>
          ) : null}
          <span className="tabular-nums text-muted">
            SKU {position.index} of {position.total}
          </span>
          {position.next ? (
            <Link href={href(position.next)} className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-3 py-1.5 font-medium hover:bg-canvas">
              Next <ChevronRight className="size-4" aria-hidden />
            </Link>
          ) : null}
        </nav>
      </div>

      <div className="mb-6">
        <p className="eyebrow mb-1 text-brand-600">SKU pricing</p>
        <h1 className="font-display text-2xl font-extrabold text-navy-900">{p.sku}</h1>
        <p className="mt-1 text-sm text-muted">{p.name}</p>
        <p className="mt-2 text-sm text-navy-800">
          Selling price {rs(p.sellingPrice)} · MRP {rs(p.mrp)} · GST {p.gstPct}%{p.gstAssumed ? " (assumed)" : ""} · shipping weight {p.weight.kg.toFixed(2)} kg (
          {p.weight.basis === "assumed" ? "assumed" : p.weight.basis}) · {ZONE_LABELS[settings.zone]} zone
        </p>
      </div>

      <RatesNote settings={settings} />

      {p.flags.length ? (
        <Alert tone="info" className="mb-6">
          <ul className="list-disc space-y-0.5 pl-4">
            {p.flags.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="mb-6 grid gap-6 xl:grid-cols-2">
        {MARKETPLACES.map((m) => (
          <ChannelCard key={m} c={p.channels[m]} target={settings.targetMarginPct} />
        ))}
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Costs per unit" description={costs ? `Saved ${formatDate(costs.updatedAt)}. Shared by every analysis of this brand.` : "Not entered yet."} />
          <CardBody>
            {ws.canWrite ? (
              <CostForm brandId={run.brand_id} sku={sku} initial={costs} />
            ) : costs ? (
              <p className="text-sm">
                Unit {rs(costs.unitCost)} · packaging {rs(costs.packagingCost)} · other {rs(costs.otherCost)}
              </p>
            ) : (
              <p className="text-sm text-muted">No costs.</p>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Competitor prices" description="Entered by your team or uploaded from a sheet. Cheapest first." />
          {competitors.length ? (
            <ul className="divide-y divide-line">
              {competitors.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3 px-6 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-navy-900">
                      {c.competitor} <span className="font-normal text-muted">· {COMPETITOR_MARKETPLACE_LABELS[c.marketplace]}</span>
                    </p>
                    {c.product ? <p className="truncate text-xs text-muted">{c.product}</p> : null}
                    <p className="text-xs text-muted">
                      Seen {formatDate(c.observed_on)} · {c.source === "csv" ? "from a sheet" : "typed in"}
                      {c.url ? (
                        <>
                          {" · "}
                          <a href={c.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-brand-600 hover:text-brand-700">
                            link <ExternalLink className="size-3" aria-hidden />
                          </a>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="font-semibold tabular-nums">{rs(c.price)}</span>
                    {ws.canWrite ? <DeleteCompetitorButton id={c.id} /> : null}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <CardBody>
              <p className="text-sm text-muted">No competitor prices yet.</p>
            </CardBody>
          )}
          {ws.canWrite ? (
            <CardBody className="border-t border-line">
              <CompetitorForm brandId={run.brand_id} sku={sku} />
            </CardBody>
          ) : null}
        </Card>
      </div>
    </>
  );
}
