import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, ArrowLeft, Building2, TrendingDown, TrendingUp, Upload } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { InventoryUploader } from "@/components/inventory/inventory-uploader";
import { InventoryReportButton } from "@/components/inventory/report-button";
import { InventorySettingsForm } from "@/components/inventory/settings-form";
import { DeleteUploadButton } from "@/components/inventory/delete-upload-button";
import { rs } from "@/components/pricing/format";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrandInventory } from "@/lib/services/inventory";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { formatDate, formatDateTime, formatNumber } from "@/lib/domain/format";
import {
  SALES_CHANNEL_LABELS,
  SKU_STATUS_LABELS,
  STOCK_SOURCE_LABELS,
  STOCK_SOURCES,
  type InventoryAlert,
  type SalesChannel,
  type SkuStatus,
  type StockSource,
} from "@/lib/domain/inventory";
import type { InventoryReport } from "@/lib/ai/inventory";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Inventory" };
// Writing the report runs as a Server Action on this page: allow time for one Claude call.
export const maxDuration = 120;

const STATUS_TONE: Record<SkuStatus, BadgeTone> = {
  out_of_stock: "red",
  critical: "red",
  reorder: "amber",
  healthy: "green",
  overstock: "blue",
  not_selling: "neutral",
  no_stock_data: "amber",
  no_sales_data: "neutral",
};
const SEVERITY_TONE: Record<InventoryAlert["severity"], BadgeTone> = { high: "red", medium: "amber", low: "neutral" };
const SEVERITY_LABEL: Record<InventoryAlert["severity"], string> = { high: "Urgent", medium: "This week", low: "Watch" };
const HEALTH: Record<InventoryReport["health"], { label: string; tone: BadgeTone }> = {
  good: { label: "Good", tone: "green" },
  watch: { label: "Watch", tone: "blue" },
  at_risk: { label: "At risk", tone: "amber" },
  critical: { label: "Critical", tone: "red" },
  unclear: { label: "Not enough data", tone: "neutral" },
};
const ACTION_LABELS: Record<InventoryReport["actions"][number]["action"], string> = {
  reorder: "Reorder",
  send_to_fba: "Send to FBA",
  send_to_flipkart: "Send to Flipkart",
  clear_aged_stock: "Clear aged stock",
  pause_reorders: "Pause reorders",
  recount: "Recount",
  add_data: "Add data",
  review: "Review",
};
const URGENCY: Record<InventoryReport["actions"][number]["urgency"], string> = { today: "Today", this_week: "This week", this_month: "This month" };
const UPLOAD_SOURCE: Record<string, string> = { ...STOCK_SOURCE_LABELS, ...SALES_CHANNEL_LABELS, amazon: "Amazon", mixed: "Several channels" };

const n = (v: number) => formatNumber(v);
const th = "px-3 py-3 font-medium";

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

export default async function BrandInventoryPage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getBrandInventory(await createClient(), ws, brandId);
  if (!data) notFound();
  const { brand, settings, analysis, alerts, uploads, report } = data;
  const { summary, skus, reconciliation: rec, stockDates } = analysis;
  const needAction = summary.statusCounts.out_of_stock + summary.statusCounts.critical + summary.statusCounts.reorder;
  const places = STOCK_SOURCES.filter((p) => skus.some((s) => s.places[p]));
  const hasStock = uploads.some((u) => u.kind === "stock");
  const hasSales = uploads.some((u) => u.kind === "sales");
  const ageTotals = skus.reduce(
    (a, s) => ({ d0_90: a.d0_90 + s.ageing.d0_90, d91_180: a.d91_180 + s.ageing.d91_180, d181_365: a.d181_365 + s.ageing.d181_365, d365_plus: a.d365_plus + s.ageing.d365_plus, unknown: a.unknown + s.ageing.unknown }),
    { d0_90: 0, d91_180: 0, d181_365: 0, d365_plus: 0, unknown: 0 },
  );
  const ageKnown = ageTotals.d0_90 + ageTotals.d91_180 + ageTotals.d181_365 + ageTotals.d365_plus;

  return (
    <>
      <Link href="/inventory" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Inventory & warehouse
      </Link>

      <PageHeader
        eyebrow="Inventory & warehouse"
        title={brand.name}
        description={
          summary.salesFrom
            ? `Sales history ${formatDate(summary.salesFrom)} to ${formatDate(summary.salesTo!)}${summary.weeklySales ? " (weekly totals)" : ""} · lead time ${settings.leadTimeDays} days · safety stock ${settings.safetyDays} days`
            : `Lead time ${settings.leadTimeDays} days · safety stock ${settings.safetyDays} days`
        }
        actions={
          <>
            {ws.canWrite ? (
              <ButtonLink href="#upload">
                <Upload className="size-4" aria-hidden /> Upload data
              </ButtonLink>
            ) : null}
            <ButtonLink href={`/brands/${brand.id}`} variant="secondary">
              <Building2 className="size-4" aria-hidden /> Brand
            </ButtonLink>
          </>
        }
      >
        <HeroStats
          items={[
            { label: "SKUs", value: n(summary.skuCount) },
            { label: "Units available", value: n(summary.availableUnits) },
            { label: "Stock value", value: summary.stockValue ? rs(Math.round(summary.stockValue)) : "—" },
            { label: "SKUs needing action", value: n(needAction) },
          ]}
        />
      </PageHeader>

      {!hasStock || !hasSales ? (
        <Alert tone="info" className="mb-6">
          {!hasStock && !hasSales
            ? "Start by uploading a stock report and your sales history below. Try the Steelnest sample files to see how it works."
            : !hasStock
              ? "Add a stock report (Amazon FBA, Flipkart or your own warehouse) to see days of cover and reorder plans."
              : "Add your sales history to get the demand forecast, days of cover and reorder quantities."}
        </Alert>
      ) : null}

      {Object.keys(stockDates).length ? (
        <p className="mb-6 text-sm text-muted">
          Stock reports:{" "}
          {(Object.entries(stockDates) as [StockSource, string][]).map(([p, d], i) => (
            <span key={p}>
              {i ? " · " : ""}
              {STOCK_SOURCE_LABELS[p]} as of {formatDate(d)}
            </span>
          ))}
        </p>
      ) : null}

      {alerts.length ? (
        <Card className="mb-6">
          <CardHeader title="Alerts" description={`${n(alerts.length)} alert${alerts.length === 1 ? "" : "s"}, most urgent first. Every number is worked out from your uploaded files.`} />
          <ul className="divide-y divide-line">
            {alerts.slice(0, 30).map((a, i) => (
              <li key={`${a.kind}-${a.sku}-${i}`} className="flex flex-wrap items-start gap-3 px-6 py-3 text-sm">
                <Badge tone={SEVERITY_TONE[a.severity]}>{SEVERITY_LABEL[a.severity]}</Badge>
                <span className="font-medium text-navy-900">{a.sku}</span>
                <span className="min-w-0 flex-1 text-navy-800">{a.message}</span>
              </li>
            ))}
          </ul>
          {alerts.length > 30 ? <p className="border-t border-line px-6 py-3 text-xs text-muted">and {alerts.length - 30} more, shown in the SKU table below.</p> : null}
        </Card>
      ) : null}

      {skus.length ? (
        <Card className="mb-6">
          <CardHeader
            title="Every SKU"
            description={`Forecast = units per day expected (60% last 4 weeks, 40% last 12 weeks). Cover = days the available stock lasts at that rate. Reorder when stock plus inbound drops below ${settings.leadTimeDays}-day lead time plus ${settings.safetyDays} safety days of sales.`}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className={th}>SKU</th>
                  <th scope="col" className={th}>Status</th>
                  {places.map((p) => (
                    <th key={p} scope="col" className={`${th} text-right`}>
                      {STOCK_SOURCE_LABELS[p]}
                    </th>
                  ))}
                  <th scope="col" className={`${th} text-right`}>Forecast / day</th>
                  <th scope="col" className={`${th} text-right`}>Cover</th>
                  <th scope="col" className={`${th} text-right`}>Reorder</th>
                  <th scope="col" className={th}>Send to marketplace</th>
                  <th scope="col" className={`${th} text-right`}>Over 180 days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {skus.map((s) => (
                  <tr key={s.sku} className="align-top hover:bg-canvas/60">
                    <td className="max-w-[240px] px-3 py-3">
                      <span className="font-medium text-navy-900">{s.sku}</span>
                      {s.name ? (
                        <p className="truncate text-xs text-muted" title={s.name}>
                          {s.name}
                        </p>
                      ) : null}
                      {s.flags.length ? (
                        <p className="mt-1 inline-flex items-center gap-1 text-xs text-amber-700" title={s.flags.join("\n")}>
                          <AlertTriangle className="size-3" aria-hidden /> {s.flags.length} note{s.flags.length === 1 ? "" : "s"}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={STATUS_TONE[s.status]}>{SKU_STATUS_LABELS[s.status]}</Badge>
                    </td>
                    {places.map((p) => {
                      const st = s.places[p];
                      return (
                        <td key={p} className="px-3 py-3 text-right tabular-nums">
                          {st ? (
                            <>
                              {n(st.available)}
                              {st.inbound ? <span className="block text-xs text-muted">+{n(st.inbound)} inbound</span> : null}
                            </>
                          ) : (
                            <span className="text-muted">—</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-3 py-3 text-right tabular-nums">
                      {s.forecast.daily ? (s.forecast.daily >= 10 ? Math.round(s.forecast.daily) : Math.round(s.forecast.daily * 10) / 10) : <span className="text-muted">0</span>}
                      {s.forecast.trendPct !== null ? (
                        <span className={`flex items-center justify-end gap-0.5 text-xs ${s.forecast.trendPct >= 0 ? "text-emerald-700" : "text-red-700"}`}>
                          {s.forecast.trendPct >= 0 ? <TrendingUp className="size-3" aria-hidden /> : <TrendingDown className="size-3" aria-hidden />}
                          {s.forecast.trendPct > 0 ? "+" : ""}
                          {s.forecast.trendPct}%
                        </span>
                      ) : null}
                      {Object.keys(s.forecast.byChannel).length > 1 ? (
                        <span className="block text-xs text-muted">
                          {(Object.entries(s.forecast.byChannel) as [SalesChannel, number][])
                            .filter(([, v]) => v > 0)
                            .map(([c, v]) => `${SALES_CHANNEL_LABELS[c]} ${Math.round(v * 10) / 10}`)
                            .join(" · ")}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {s.coverDays !== null ? (
                        <>
                          <span className={s.coverDays < s.leadTimeDays ? "font-semibold text-red-700" : s.coverDays > settings.overstockDays ? "text-sky-700" : ""}>{n(Math.floor(s.coverDays))} days</span>
                          {s.stockOutDate ? <span className="block text-xs text-muted">to {formatDate(s.stockOutDate)}</span> : null}
                        </>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {s.reorderUnits ? (
                        <span className="font-semibold text-navy-900">{n(s.reorderUnits)} units</span>
                      ) : s.orderInDays !== null ? (
                        <span className="text-xs text-muted">in {n(s.orderInDays)} days</span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs">
                      {s.marketplacePlans.filter((p) => p.sendUnits || p.shortUnits).length ? (
                        s.marketplacePlans
                          .filter((p) => p.sendUnits || p.shortUnits)
                          .map((p) => (
                            <span key={p.place} className="block">
                              <span className="font-semibold text-navy-900">{n(p.sendUnits)}</span> to {STOCK_SOURCE_LABELS[p.place]}
                              {p.shortUnits ? <span className="text-red-700"> ({n(p.shortUnits)} short)</span> : null}
                            </span>
                          ))
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{s.agedUnits ? <span className="text-amber-700">{n(s.agedUnits)}</span> : <span className="text-muted">0</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line px-6 py-3 text-xs text-muted">
            Send-to-marketplace plans keep {settings.marketplaceCoverDays} days of sales at Amazon FBA and Flipkart, counting {settings.transferDays} days to get stock there. They only appear for SKUs that already have stock there, so SKUs you ship yourself (FBM) aren&apos;t moved.
          </p>
        </Card>
      ) : null}

      {skus.length ? (
        <div className="mb-6 grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Stock ageing" description="From the age columns of Amazon's inventory-age report or the received dates in your warehouse sheet." />
            <CardBody>
              {ageKnown ? (
                <dl className="grid grid-cols-2 gap-4 text-sm sm:grid-cols-4">
                  {(
                    [
                      ["0–90 days", ageTotals.d0_90, ""],
                      ["91–180 days", ageTotals.d91_180, ""],
                      ["181–365 days", ageTotals.d181_365, "text-amber-700"],
                      ["Over 1 year", ageTotals.d365_plus, "text-red-700"],
                    ] as const
                  ).map(([label, v, tone]) => (
                    <div key={label}>
                      <dt className="text-xs uppercase tracking-wide text-muted">{label}</dt>
                      <dd className={`mt-1 font-display text-2xl font-bold tabular-nums ${tone}`}>{n(v)}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-sm text-muted">No ages yet. Upload Amazon&apos;s inventory-age report, or add a Received date column to your warehouse sheet.</p>
              )}
              {ageKnown && ageTotals.unknown ? <p className="mt-3 text-xs text-muted">{n(ageTotals.unknown)} units have no age information.</p> : null}
              {summary.agedUnits ? (
                <p className="mt-3 text-sm text-navy-800">
                  {n(summary.agedUnits)} units are older than 180 days{summary.agedValue ? `, worth about ${rs(Math.round(summary.agedValue))} at cost` : ""}.
                </p>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Warehouse reconciliation" description="System stock against physical counts, and SKUs missing from your files." />
            <CardBody className="space-y-4 text-sm">
              {rec.countDifferences.length ? (
                <div>
                  <h3 className="font-semibold text-navy-900">Count differences</h3>
                  <table className="mt-2 w-full text-left">
                    <thead className="text-xs uppercase tracking-wide text-muted">
                      <tr>
                        <th scope="col" className="py-1 font-medium">SKU</th>
                        <th scope="col" className="py-1 text-right font-medium">System</th>
                        <th scope="col" className="py-1 text-right font-medium">Counted</th>
                        <th scope="col" className="py-1 text-right font-medium">Difference</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rec.countDifferences.slice(0, 15).map((d) => (
                        <tr key={`${d.sku}-${d.location}`}>
                          <td className="py-1">
                            {d.sku}
                            {d.location ? <span className="text-xs text-muted"> · {d.location}</span> : null}
                          </td>
                          <td className="py-1 text-right tabular-nums">{n(d.book)}</td>
                          <td className="py-1 text-right tabular-nums">{n(d.counted)}</td>
                          <td className={`py-1 text-right font-semibold tabular-nums ${d.difference < 0 ? "text-red-700" : "text-emerald-700"}`}>
                            {d.difference > 0 ? "+" : ""}
                            {n(d.difference)}
                            {d.value !== null ? <span className="block text-xs font-normal text-muted">{rs(d.value)}</span> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-muted">No count differences. Add System qty and Counted qty columns to your warehouse sheet to check them.</p>
              )}
              {rec.sellingWithoutStock.length ? (
                <p>
                  <span className="font-semibold text-navy-900">Selling but in no stock report:</span> {rec.sellingWithoutStock.join(", ")}
                </p>
              ) : null}
              {rec.notInCatalogue.length ? (
                <p>
                  <span className="font-semibold text-navy-900">In stock reports but not in the product catalogue:</span> {rec.notInCatalogue.slice(0, 20).join(", ")}
                  {rec.notInCatalogue.length > 20 ? ` and ${rec.notInCatalogue.length - 20} more` : ""}
                </p>
              ) : null}
              {rec.unsellable.length ? (
                <p>
                  <span className="font-semibold text-navy-900">Damaged or unsellable:</span> {rec.unsellable.map((u) => `${u.sku} (${n(u.units)})`).join(", ")}
                </p>
              ) : null}
            </CardBody>
          </Card>
        </div>
      ) : null}

      <Card className="mb-6">
        <CardHeader
          title="Inventory report"
          description="Claude reads the numbers above and writes the summary and actions. It doesn't calculate quantities itself."
          action={report ? <Badge tone={report.stale ? "amber" : "green"}>{report.stale ? "Numbers changed since this report" : `Written ${formatDateTime(report.updatedAt)}`}</Badge> : null}
        />
        <CardBody className="space-y-6">
          {report ? (
            <>
              <div>
                <p className="font-display text-lg font-bold text-navy-900">{report.content.headline}</p>
                <p className="mt-2">
                  <Badge tone={HEALTH[report.content.health].tone}>Stock health: {HEALTH[report.content.health].label}</Badge>
                </p>
              </div>
              <List title="Key findings" items={report.content.summary} />
              {report.content.actions.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">What to do</h3>
                  <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                    {report.content.actions.map((a, i) => (
                      <li key={`${a.sku}-${i}`} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                        <Badge tone={a.urgency === "today" ? "red" : a.urgency === "this_week" ? "amber" : "neutral"}>{URGENCY[a.urgency]}</Badge>
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-navy-900">{a.sku}</span> <span className="text-xs text-muted">· {ACTION_LABELS[a.action]}</span>
                          <p className="text-navy-800">{a.note}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div>
                <h3 className="text-sm font-semibold text-navy-900">Reorder plan</h3>
                <p className="mt-2 text-sm text-navy-800">{report.content.reorder_plan}</p>
              </div>
              <div className="grid gap-6 md:grid-cols-2">
                <List title="Risks" items={report.content.risks} />
                <List title="Missing data" items={report.content.data_gaps} />
              </div>
              <p className="text-xs text-muted">Written by {report.model ?? "Claude"}. Check the quantities in the table above before placing orders.</p>
            </>
          ) : (
            <p className="text-sm text-muted">No report yet. Upload a stock report and sales history first for a useful report.</p>
          )}
          {ws.canWrite ? (
            isClaudeConfigured() ? (
              <InventoryReportButton brandId={brand.id} hasReport={Boolean(report)} stale={report?.stale ?? false} />
            ) : (
              <p className="text-sm text-amber-700">AI report is off: add ANTHROPIC_API_KEY on the server. The alerts and plans above still work.</p>
            )
          ) : null}
        </CardBody>
      </Card>

      {ws.canWrite ? (
        <Card id="upload" className="mb-6 scroll-mt-6">
          <CardHeader title="Upload a stock report or sales history" description="Excel or CSV. ElevanX guesses what the file is; check the two choices before saving." />
          <CardBody>
            <InventoryUploader brandId={brand.id} />
          </CardBody>
        </Card>
      ) : null}

      {uploads.length ? (
        <Card className="mb-6">
          <CardHeader title="Uploaded files" description="Stock reports in use, one per place, and the sales files behind the forecast." />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">File</th>
                  <th scope="col" className="px-6 py-3 font-medium">Type</th>
                  <th scope="col" className="px-6 py-3 font-medium">Covers</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">SKUs</th>
                  <th scope="col" className="px-6 py-3 font-medium">Uploaded</th>
                  {ws.canWrite ? <th scope="col" className="px-6 py-3"><span className="sr-only">Remove</span></th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {uploads.map((u) => (
                  <tr key={u.id}>
                    <td className="max-w-[260px] truncate px-6 py-3 font-medium" title={u.file_name}>
                      {u.file_name}
                    </td>
                    <td className="px-6 py-3">
                      {u.kind === "stock" ? "Stock" : "Sales"} · {UPLOAD_SOURCE[u.source] ?? u.source}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">
                      {u.kind === "stock" ? (u.as_of ? `as of ${formatDate(u.as_of)}` : "—") : u.period_start ? `${formatDate(u.period_start)} – ${formatDate(u.period_end!)}` : "—"}
                    </td>
                    <td className="px-6 py-3 text-right tabular-nums">{n(u.sku_count)}</td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{formatDateTime(u.created_at)}</td>
                    {ws.canWrite ? (
                      <td className="px-6 py-3 text-right">
                        <DeleteUploadButton id={u.id} fileName={u.file_name} />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Reorder settings" description={`Used for this brand's reorder points, quantities and FBA plans.${data.settingsSaved ? "" : " These are the defaults; change them to match your supplier."}`} />
        <CardBody>
          <InventorySettingsForm brandId={brand.id} settings={settings} disabled={!ws.canWrite} />
        </CardBody>
      </Card>
    </>
  );
}
