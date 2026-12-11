import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Info, Upload } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { SalesTrendChart } from "@/components/performance/trend-chart";
import { HealthCheckForm } from "@/components/performance/health-check-form";
import { DeleteHealthCheckButton } from "@/components/performance/delete-health-check-button";
import { PerformanceReportButton } from "@/components/performance/report-button";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrandPerformance } from "@/lib/services/marketplace-performance";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { formatDate, formatDateTime, formatNumber } from "@/lib/domain/format";
import { MARKETPLACE_LABELS } from "@/lib/domain/marketplace-report";
import { SKU_FLAG_LABELS, SKU_TREND_LABELS, type SkuTrend } from "@/lib/domain/marketplace-performance";
import type { PerformanceReport } from "@/lib/ai/marketplace-performance";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Marketplace performance" };
// Writing the report runs as a Server Action on this page: allow time for one Claude call.
export const maxDuration = 120;

const TREND_TONE: Record<SkuTrend, BadgeTone> = { growing: "green", steady: "neutral", declining: "amber", stopped: "red", new: "blue", no_history: "neutral" };
const MOMENTUM: Record<PerformanceReport["momentum"], { label: string; tone: BadgeTone }> = {
  growing: { label: "Growing", tone: "green" },
  steady: { label: "Steady", tone: "blue" },
  declining: { label: "Declining", tone: "red" },
  unclear: { label: "Not enough history", tone: "neutral" },
};
const ACTION_LABELS: Record<PerformanceReport["actions"][number]["action"], string> = {
  fix_listing: "Fix listing",
  win_buy_box: "Win back buy box",
  restock: "Restock",
  reduce_returns: "Cut returns",
  reduce_cancellations: "Cut cancellations",
  improve_ratings: "Improve ratings",
  fix_account_health: "Fix account health",
  push_winner: "Push a winner",
  investigate: "Look into it",
  add_data: "Add data",
};
const URGENCY: Record<PerformanceReport["actions"][number]["urgency"], string> = { today: "Today", this_week: "This week", this_month: "This month" };
const MK: Record<"amazon" | "flipkart" | "both", string> = { amazon: "Amazon", flipkart: "Flipkart", both: "Amazon & Flipkart" };

const rupees = (v: number | null) => (v === null ? "—" : `₹${Math.round(v).toLocaleString("en-IN")}`);
const pct = (v: number | null) => (v === null ? "—" : `${v}%`);
const n = (v: number | null) => (v === null ? "—" : formatNumber(Math.round(v)));
const th = "px-3 py-3 font-medium";
const thr = `${th} text-right`;
const td = "px-3 py-3 text-right tabular-nums";

function Change({ value, unit = "%", invert = false }: { value: number | null; unit?: string; invert?: boolean }) {
  if (value === null) return null;
  const good = invert ? value < 0 : value > 0;
  const tone = value === 0 ? "text-muted" : good ? "text-emerald-700" : "text-red-700";
  return (
    <span className={`block text-xs font-medium ${tone}`}>
      {value > 0 ? "▲ +" : value < 0 ? "▼ " : ""}
      {value}
      {unit}
    </span>
  );
}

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

export default async function BrandPerformancePage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getBrandPerformance(await createClient(), ws, brandId);
  if (!data) notFound();
  const { brand, uploads, health, analysis, report } = data;
  const { marketplaces, totals, skus, notes, counts } = analysis;
  const uploadHref = `/audits/marketplace/${brand.id}#upload`;
  const hasSales = marketplaces.some((m) => m.current);
  const healthAlerts = analysis.health.flatMap((h) => h.alerts);

  return (
    <>
      <Link href="/performance" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Marketplace performance
      </Link>

      <PageHeader
        eyebrow="Marketplace performance"
        title={brand.name}
        description={
          totals.asOf
            ? `Sales up to ${formatDate(totals.asOf)}. Figures are per 30 days, so periods of different lengths compare fairly. All worked out by plain code from the uploaded reports.`
            : "Upload Amazon or Flipkart sales reports to see how this brand is selling over time."
        }
        actions={
          <ButtonLink href={uploadHref} variant="secondary">
            <Upload className="size-4" aria-hidden /> Upload sales reports
          </ButtonLink>
        }
      >
        <HeroStats
          items={[
            {
              label: "Sales / 30 days",
              value: (
                <>
                  {rupees(totals.monthlyRevenue)}
                  {totals.revenueChangePct !== null ? <span className="ml-2 text-sm font-semibold">{totals.revenueChangePct > 0 ? "▲ +" : "▼ "}{totals.revenueChangePct}%</span> : null}
                </>
              ),
            },
            { label: "Units / 30 days", value: hasSales ? n(totals.monthlyUnits) : "—" },
            { label: "Return rate", value: pct(totals.returnRatePct) },
            { label: "Cancellation rate", value: pct(totals.cancelRatePct) },
          ]}
        />
      </PageHeader>

      {!uploads.length ? (
        <Alert tone="info" className="mb-6">
          No sales reports for {brand.name} yet. Sales reports are uploaded in one place for every agent: go to{" "}
          <Link href={uploadHref} className="font-semibold underline">
            Brand audits → Marketplace reports → {brand.name}
          </Link>{" "}
          and use &ldquo;Upload a report&rdquo;. For trends, upload an orders report covering at least the last 60 days (Amazon orders report or Flipkart orders report), and
          the Amazon Business Report for this month and last month. Try the Steelnest sample files to see how it works.
        </Alert>
      ) : null}

      {hasSales ? (
        <Card className="mb-6">
          <CardHeader
            title="By marketplace"
            description="Now = the latest 30 days (or latest report), before = the 30 days (or report) before that. Conversion = units ÷ sessions. Buy box is weighted by sessions."
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className={th}>Marketplace</th>
                  <th scope="col" className={thr}>Sales / 30 days</th>
                  <th scope="col" className={thr}>Before</th>
                  <th scope="col" className={thr}>Units / 30 days</th>
                  <th scope="col" className={thr}>Avg price</th>
                  <th scope="col" className={thr}>Sessions / 30 days</th>
                  <th scope="col" className={thr}>Conversion</th>
                  <th scope="col" className={thr}>Buy box</th>
                  <th scope="col" className={thr}>Cancelled</th>
                  <th scope="col" className={thr}>Returned</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {marketplaces.map((m) => (
                  <tr key={m.marketplace} className="align-top">
                    <td className="px-3 py-3">
                      <span className="font-medium text-navy-900">{MARKETPLACE_LABELS[m.marketplace]}</span>
                      <span className="block text-xs text-muted">
                        {m.current ? `${formatDate(m.current.from)} – ${formatDate(m.current.to)}` : "No sales data"}
                        {m.source === "orders" ? " · from order files" : m.source === "reports" ? " · from report totals" : ""}
                      </span>
                    </td>
                    <td className={td}>
                      {rupees(m.current?.monthlyRevenue ?? null)}
                      <Change value={m.revenueChangePct} />
                    </td>
                    <td className={`${td} text-muted`}>{rupees(m.previous?.monthlyRevenue ?? null)}</td>
                    <td className={td}>
                      {n(m.current?.monthlyUnits ?? null)}
                      <Change value={m.unitsChangePct} />
                    </td>
                    <td className={td}>{rupees(m.current?.avgPrice ?? null)}</td>
                    <td className={td}>
                      {n(m.traffic.current?.monthlySessions ?? null)}
                      {m.traffic.previous ? <span className="block text-xs text-muted">before {n(m.traffic.previous.monthlySessions)}</span> : null}
                    </td>
                    <td className={td}>
                      {pct(m.traffic.current?.conversionPct ?? null)}
                      <Change value={m.conversionChangePct} />
                    </td>
                    <td className={td}>
                      {pct(m.traffic.current?.buyBoxPct ?? null)}
                      <Change value={m.buyBoxChangePts} unit=" pts" />
                    </td>
                    <td className={td}>
                      {pct(m.current?.cancelRatePct ?? null)}
                      {m.previous?.cancelRatePct != null && m.current?.cancelRatePct != null ? <span className="block text-xs text-muted">before {m.previous.cancelRatePct}%</span> : null}
                    </td>
                    <td className={td}>
                      {pct(m.current?.returnRatePct ?? null)}
                      {m.previous?.returnRatePct != null && m.current?.returnRatePct != null ? <span className="block text-xs text-muted">before {m.previous.returnRatePct}%</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {marketplaces.some((m) => m.trend.length > 1) ? (
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          {marketplaces
            .filter((m) => m.trend.length > 1)
            .map((m) => (
              <Card key={m.marketplace}>
                <CardHeader
                  title={`${MARKETPLACE_LABELS[m.marketplace]} sales ${m.trendBy === "week" ? "by week" : "by report"}`}
                  description={m.trendBy === "week" ? "Monday to Sunday. Lighter bars are part weeks at the start or end of the files." : "One bar per uploaded sales report."}
                />
                <CardBody>
                  <SalesTrendChart data={m.trend} title={`${MARKETPLACE_LABELS[m.marketplace]} sales`} />
                </CardBody>
              </Card>
            ))}
        </div>
      ) : null}

      {notes.length ? (
        <Alert tone="info" className="mb-6">
          <span className="inline-flex items-center gap-1 font-semibold">
            <Info className="size-4" aria-hidden /> To get more out of this page
          </span>
          <ul className="mt-1 list-disc pl-5">
            {notes.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {skus.length ? (
        <Card className="mb-6">
          <CardHeader
            title="SKUs"
            description={`Biggest change in sales first. ${counts.declining + counts.stopped} declining or stopped, ${counts.growing + counts.new} growing or new, ${counts.high_returns} with high returns, ${counts.conversion_drop + counts.buy_box_drop + counts.low_buy_box} with conversion or buy box problems.`}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className={th}>SKU</th>
                  <th scope="col" className={th}>Trend</th>
                  <th scope="col" className={thr}>Sales / 30 days</th>
                  <th scope="col" className={thr}>Change</th>
                  <th scope="col" className={thr}>Units / 30 days</th>
                  <th scope="col" className={thr}>Conversion</th>
                  <th scope="col" className={thr}>Buy box</th>
                  <th scope="col" className={thr}>Returns</th>
                  <th scope="col" className={th}>Watch out</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {skus.slice(0, 100).map((s) => (
                  <tr key={`${s.marketplace}-${s.sku}`} className="align-top hover:bg-canvas/60">
                    <td className="max-w-[240px] px-3 py-3">
                      <span className="font-medium text-navy-900">{s.sku}</span>
                      <span className="block truncate text-xs text-muted" title={s.title ?? ""}>
                        {MARKETPLACE_LABELS[s.marketplace]}
                        {s.title ? ` · ${s.title}` : ""}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={TREND_TONE[s.trend]}>{SKU_TREND_LABELS[s.trend]}</Badge>
                    </td>
                    <td className={td}>
                      {rupees(s.monthlyRevenue)}
                      {s.previousMonthlyRevenue !== null ? <span className="block text-xs text-muted">before {rupees(s.previousMonthlyRevenue)}</span> : null}
                    </td>
                    <td className={`${td} ${(s.revenueChange ?? 0) < 0 ? "text-red-700" : (s.revenueChange ?? 0) > 0 ? "text-emerald-700" : ""}`}>
                      {s.revenueChange === null ? "—" : `${s.revenueChange > 0 ? "+" : s.revenueChange < 0 ? "−" : ""}${rupees(Math.abs(s.revenueChange))}`}
                      {s.revenueChangePct !== null ? <span className="block text-xs">{s.revenueChangePct > 0 ? "+" : ""}{s.revenueChangePct}%</span> : null}
                    </td>
                    <td className={td}>{n(s.monthlyUnits)}</td>
                    <td className={td}>
                      {pct(s.conversionPct)}
                      {s.previousConversionPct !== null ? <span className="block text-xs text-muted">before {s.previousConversionPct}%</span> : null}
                    </td>
                    <td className={td}>
                      {pct(s.buyBoxPct)}
                      {s.previousBuyBoxPct !== null ? <span className="block text-xs text-muted">before {s.previousBuyBoxPct}%</span> : null}
                    </td>
                    <td className={td}>
                      {pct(s.returnRatePct)}
                      {s.returnedUnits ? <span className="block text-xs text-muted">{formatNumber(s.returnedUnits)} units</span> : null}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex flex-wrap gap-1">
                        {s.flags.map((f) => (
                          <Badge key={f} tone={f === "high_returns" || f === "high_cancellations" ? "red" : "amber"}>
                            {SKU_FLAG_LABELS[f]}
                          </Badge>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {skus.length > 100 ? <p className="border-t border-line px-6 py-3 text-xs text-muted">and {skus.length - 100} more.</p> : null}
        </Card>
      ) : null}

      <Card className="mb-6">
        <CardHeader
          title="Account health and ratings"
          description="Typed in from Amazon Seller Central (Performance → Account Health, and Customer Feedback) or Flipkart Seller Hub (Growth → Seller Rating and Performance)."
        />
        <CardBody className="space-y-6">
          {analysis.health.length ? (
            <div className="grid gap-4 md:grid-cols-2">
              {analysis.health.map((h) => (
                <div key={h.marketplace} className="rounded-xl border border-line p-4 text-sm">
                  <p className="font-semibold text-navy-900">
                    {MARKETPLACE_LABELS[h.marketplace]} <span className="font-normal text-muted">· checked {formatDate(h.latest.checked_on)}</span>
                  </p>
                  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1">
                    {(
                      [
                        ["Seller rating", h.latest.seller_rating, h.previous?.seller_rating, " / 5"],
                        ["Product rating", h.latest.product_rating, h.previous?.product_rating, " / 5"],
                        ["Ratings", h.latest.ratings_count, h.previous?.ratings_count, ""],
                        ["Order defect rate", h.latest.order_defect_pct, h.previous?.order_defect_pct, "%"],
                        ["Cancellation rate", h.latest.cancellation_pct, h.previous?.cancellation_pct, "%"],
                        ["Late dispatch rate", h.latest.late_dispatch_pct, h.previous?.late_dispatch_pct, "%"],
                        ["Account Health Rating", h.latest.account_health_score, h.previous?.account_health_score, ""],
                      ] as const
                    )
                      .filter(([, v]) => v !== null)
                      .map(([label, v, before, unit]) => (
                        <div key={label} className="contents">
                          <dt className="text-muted">{label}</dt>
                          <dd className="text-right tabular-nums text-navy-900">
                            {formatNumber(v as number)}
                            {unit}
                            {before !== null && before !== undefined && before !== v ? <span className="ml-1 text-xs text-muted">(was {formatNumber(before)})</span> : null}
                          </dd>
                        </div>
                      ))}
                  </dl>
                  {h.alerts.length ? (
                    <ul className="mt-3 space-y-1">
                      {h.alerts.map((a) => (
                        <li key={a.metric} className="flex items-center gap-2">
                          <Badge tone={a.level === "attention" ? "red" : "amber"}>{a.level === "attention" ? "Act now" : "Watch"}</Badge>
                          <span>
                            {a.metric} {a.value}, should be {a.limit}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="mt-3 text-emerald-700">Everything filled in is within the limits.</p>
                  )}
                  {h.latest.note ? <p className="mt-2 text-xs text-muted">Note: {h.latest.note}</p> : null}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">No health checks yet. Add one below every week or two to see ratings and account health over time.</p>
          )}

          {health.length ? (
            <details className="text-sm">
              <summary className="cursor-pointer font-medium text-brand-600">All health checks ({health.length})</summary>
              <ul className="mt-2 divide-y divide-line">
                {health.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {formatDate(h.checked_on)} · {MARKETPLACE_LABELS[h.marketplace]}
                      <span className="text-muted">
                        {[
                          h.seller_rating !== null && `seller ${h.seller_rating}`,
                          h.product_rating !== null && `product ${h.product_rating}`,
                          h.order_defect_pct !== null && `ODR ${h.order_defect_pct}%`,
                          h.cancellation_pct !== null && `cancel ${h.cancellation_pct}%`,
                          h.late_dispatch_pct !== null && `late ${h.late_dispatch_pct}%`,
                          h.account_health_score !== null && `AHR ${h.account_health_score}`,
                        ]
                          .filter(Boolean)
                          .map((t) => ` · ${t}`)
                          .join("")}
                      </span>
                    </span>
                    {ws.canWrite ? <DeleteHealthCheckButton id={h.id} label={`the ${formatDate(h.checked_on)} check`} /> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}

          {ws.canWrite ? (
            <div className="border-t border-line pt-6">
              <h3 className="mb-3 text-sm font-semibold text-navy-900">Add a health check</h3>
              <HealthCheckForm brandId={brand.id} />
            </div>
          ) : null}
        </CardBody>
      </Card>

      <Card className="mb-6">
        <CardHeader
          title="Performance report"
          description="Claude reads the numbers above and writes the review and this week's actions. It doesn't calculate anything itself."
          action={report ? <Badge tone={report.stale ? "amber" : "green"}>{report.stale ? "Numbers changed since this report" : `Written ${formatDateTime(report.updatedAt)}`}</Badge> : null}
        />
        <CardBody className="space-y-6">
          {report ? (
            <>
              <div>
                <p className="font-display text-lg font-bold text-navy-900">{report.content.headline}</p>
                <p className="mt-2">
                  <Badge tone={MOMENTUM[report.content.momentum].tone}>Momentum: {MOMENTUM[report.content.momentum].label}</Badge>
                </p>
              </div>
              <div className="grid gap-6 md:grid-cols-2">
                <List title="Key findings" items={report.content.summary} />
                <List title="Going well" items={report.content.wins} />
              </div>
              {report.content.actions.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">What to do</h3>
                  <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                    {report.content.actions.map((a, i) => (
                      <li key={`${a.target}-${i}`} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                        <Badge tone={a.urgency === "today" ? "red" : a.urgency === "this_week" ? "amber" : "neutral"}>{URGENCY[a.urgency]}</Badge>
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-navy-900">{a.target}</span>{" "}
                          <span className="text-xs text-muted">
                            · {ACTION_LABELS[a.action]} · {MK[a.marketplace]}
                          </span>
                          <p className="text-navy-800">{a.note}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div className="grid gap-6 md:grid-cols-2">
                <List title="Risks" items={report.content.risks} />
                <List title="Missing data" items={report.content.data_gaps} />
              </div>
              <p className="text-xs text-muted">Written by {report.model ?? "Claude"}. Check the numbers in the tables above before acting.</p>
            </>
          ) : (
            <p className="text-sm text-muted">No report yet. Upload sales reports (or add a health check) first, then write the report.</p>
          )}
          {ws.canWrite ? (
            isClaudeConfigured() ? (
              hasSales || healthAlerts.length || analysis.health.length ? (
                <PerformanceReportButton brandId={brand.id} hasReport={Boolean(report)} stale={report?.stale ?? false} />
              ) : null
            ) : (
              <p className="text-sm text-amber-700">AI reports are off: add ANTHROPIC_API_KEY on the server. The numbers and tables above still work.</p>
            )
          ) : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Sales reports used"
          description="Uploaded under Brand audits → Marketplace reports, shared with the audit. Older months are kept, so keep adding a new report each month."
          action={
            <ButtonLink href={uploadHref} variant="secondary">
              Manage reports
            </ButtonLink>
          }
        />
        {uploads.length ? (
          <ul className="divide-y divide-line px-6 pb-4 text-sm">
            {uploads.map((u) => (
              <li key={u.id} className="py-3">
                <span className="break-all font-medium text-navy-900">{u.file_name}</span>
                <span className="block text-xs text-muted">
                  {MARKETPLACE_LABELS[u.marketplace]} · {formatDate(u.period_start)} to {formatDate(u.period_end)} · {formatNumber(u.row_count)} SKUs
                  {u.daily_rows ? " · with order dates (weekly trend, cancellations, returns)" : " · totals only"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-6 pb-5 text-sm text-muted">None yet.</p>
        )}
      </Card>
    </>
  );
}
