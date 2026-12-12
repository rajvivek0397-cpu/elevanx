import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Building2, Info, Upload } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { AdsUploader } from "@/components/ads/ads-uploader";
import { AdsReportButton } from "@/components/ads/report-button";
import { AdsSettingsForm } from "@/components/ads/settings-form";
import { DeleteAdsUploadButton } from "@/components/ads/delete-upload-button";
import { rs } from "@/components/pricing/format";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrandAds } from "@/lib/services/ads";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { formatDate, formatDateTime, formatNumber } from "@/lib/domain/format";
import {
  ADS_MARKETPLACE_LABELS,
  ADS_REPORT_TYPE_LABELS,
  ADS_STATUS_LABELS,
  SCALE_ACOS_SHARE,
  TERM_ACTION_LABELS,
  type AdsMarketplace,
  type AdsStatus,
  type Metrics,
  type TermRow,
} from "@/lib/domain/ads";
import type { AdsReport } from "@/lib/ai/ads";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Ads" };
// Writing the report runs as a Server Action on this page: allow time for one Claude call.
export const maxDuration = 120;

const STATUS_TONE: Record<AdsStatus, BadgeTone> = { wasting: "red", over_target: "amber", on_target: "green", scale: "blue", low_data: "neutral" };
const HEALTH: Record<AdsReport["health"], { label: string; tone: BadgeTone }> = {
  efficient: { label: "Efficient", tone: "green" },
  watch: { label: "Watch", tone: "blue" },
  wasting: { label: "Wasting spend", tone: "red" },
  unclear: { label: "Not enough data", tone: "neutral" },
};
const ACTION_LABELS: Record<AdsReport["actions"][number]["action"], string> = {
  add_negative: "Add negative",
  lower_bid: "Lower bid",
  pause: "Pause",
  raise_bid: "Raise bid",
  increase_budget: "Increase budget",
  add_exact_keyword: "Add exact keyword",
  fix_listing: "Fix listing",
  add_data: "Add data",
  review: "Review",
};
const URGENCY: Record<AdsReport["actions"][number]["urgency"], string> = { today: "Today", this_week: "This week", this_month: "This month" };
const MK_SHORT: Record<AdsMarketplace | "both", string> = { amazon: "Amazon", flipkart: "Flipkart", both: "Amazon & Flipkart" };

const n = (v: number) => formatNumber(v);
const pct = (v: number | null) => (v === null ? "—" : `${v}%`);
const roas = (v: number | null) => (v === null ? "—" : `${v.toFixed(2)}×`);
const money = (v: number) => rs(Math.round(v));
const th = "px-3 py-3 font-medium";
const thr = `${th} text-right`;
const td = "px-3 py-3 text-right tabular-nums";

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

function AcosCell({ m, target }: { m: Metrics; target: number }) {
  if (m.acosPct === null) return <span className="text-muted">{m.spend ? "no sales" : "—"}</span>;
  const tone = m.acosPct > target ? "font-semibold text-red-700" : m.acosPct <= target * SCALE_ACOS_SHARE ? "text-emerald-700" : "";
  return <span className={tone}>{m.acosPct}%</span>;
}

function TermTable({ rows, target, empty }: { rows: TermRow[]; target: number; empty: string }) {
  if (!rows.length) return <p className="px-6 pb-5 text-sm text-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
          <tr>
            <th scope="col" className={th}>Search term</th>
            <th scope="col" className={th}>Campaign / ad group</th>
            <th scope="col" className={thr}>Clicks</th>
            <th scope="col" className={thr}>Spend</th>
            <th scope="col" className={thr}>Orders</th>
            <th scope="col" className={thr}>Ad sales</th>
            <th scope="col" className={thr}>ACoS</th>
            <th scope="col" className={th}>Do this</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.slice(0, 25).map((t, i) => (
            <tr key={`${t.marketplace}-${t.campaign}-${t.adGroup}-${t.term}-${t.targeting}-${i}`} className="align-top hover:bg-canvas/60">
              <td className="max-w-[240px] px-3 py-3">
                <span className="font-medium text-navy-900">{t.term}</span>
                <span className="block text-xs text-muted">
                  {MK_SHORT[t.marketplace]}
                  {t.targeting && t.targeting !== t.term ? ` · keyword: ${t.targeting}` : ""}
                  {t.matchType ? ` · ${t.matchType}` : ""}
                </span>
              </td>
              <td className="max-w-[220px] px-3 py-3 text-xs text-muted">
                <span className="block truncate" title={t.campaign ?? ""}>
                  {t.campaign ?? "—"}
                </span>
                {t.adGroup ? (
                  <span className="block truncate" title={t.adGroup}>
                    {t.adGroup}
                  </span>
                ) : null}
              </td>
              <td className={td}>{n(t.metrics.clicks)}</td>
              <td className={td}>{money(t.metrics.spend)}</td>
              <td className={td}>{n(t.metrics.orders)}</td>
              <td className={td}>{money(t.metrics.sales)}</td>
              <td className={td}>
                <AcosCell m={t.metrics} target={target} />
              </td>
              <td className="px-3 py-3 text-xs font-medium text-navy-900">{TERM_ACTION_LABELS[t.action]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 25 ? <p className="border-t border-line px-6 py-3 text-xs text-muted">and {rows.length - 25} more.</p> : null}
    </div>
  );
}

export default async function BrandAdsPage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getBrandAds(await createClient(), ws, brandId);
  if (!data) notFound();
  const { brand, analysis, uploads, report } = data;
  const { totals, marketplaces, campaigns, skus, terms, settings, notes } = analysis;
  const target = settings.targetAcosPct;
  const hasAds = marketplaces.some((m) => m.source);
  const hasTerms = uploads.some((u) => u.report_type === "search_term");

  return (
    <>
      <Link href="/ads" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Ads & performance
      </Link>

      <PageHeader
        eyebrow="Ads & performance"
        title={brand.name}
        description={`Target ACoS ${target}% · scale when ACoS is at most ${Math.round(target * SCALE_ACOS_SHARE * 10) / 10}% with ${settings.scaleMinOrders}+ orders · negate after ${settings.negateMinClicks} clicks or ${rs(settings.negateMinSpend)} with no order`}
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
            { label: "Ad spend", value: hasAds ? money(totals.spend) : "—" },
            { label: "Ad sales", value: hasAds ? money(totals.sales) : "—" },
            { label: "ACoS / ROAS", value: hasAds ? `${pct(totals.acosPct)} · ${roas(totals.roas)}` : "—" },
            { label: "TACoS", value: pct(totals.tacosPct) },
          ]}
        />
      </PageHeader>

      {!uploads.length ? (
        <Alert tone="info" className="mb-6">
          Start by uploading an Amazon or Flipkart ad report below. The search term report finds the most savings; add the advertised product report for ACoS per SKU and a
          total sales file for TACoS. Try the Steelnest sample files to see how it works.
        </Alert>
      ) : null}

      {hasAds ? (
        <Card className="mb-6">
          <CardHeader
            title="By marketplace"
            description="ACoS = ad spend ÷ ad sales. ROAS = ad sales ÷ ad spend. TACoS = ad spend ÷ all sales (needs a total sales file). Ad sales are as the marketplace attributes them."
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className={th}>Marketplace</th>
                  <th scope="col" className={thr}>Spend</th>
                  <th scope="col" className={thr}>Ad sales</th>
                  <th scope="col" className={thr}>Orders</th>
                  <th scope="col" className={thr}>ACoS</th>
                  <th scope="col" className={thr}>ROAS</th>
                  <th scope="col" className={thr}>TACoS</th>
                  <th scope="col" className={thr}>CTR</th>
                  <th scope="col" className={thr}>CPC</th>
                  <th scope="col" className={thr}>Conversion</th>
                  <th scope="col" className={thr}>Wasted spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {marketplaces.map((m) => (
                  <tr key={m.marketplace} className="align-top">
                    <td className="px-3 py-3">
                      <span className="font-medium text-navy-900">{ADS_MARKETPLACE_LABELS[m.marketplace]}</span>
                      <span className="block text-xs text-muted">
                        {m.periodStart ? `${formatDate(m.periodStart)} – ${formatDate(m.periodEnd!)}` : "No dates in file"}
                        {m.source ? ` · from the ${ADS_REPORT_TYPE_LABELS[m.source].toLowerCase()}` : ""}
                      </span>
                    </td>
                    <td className={td}>{m.source ? money(m.metrics.spend) : "—"}</td>
                    <td className={td}>{m.source ? money(m.metrics.sales) : "—"}</td>
                    <td className={td}>{m.source ? n(m.metrics.orders) : "—"}</td>
                    <td className={td}>{m.source ? <AcosCell m={m.metrics} target={target} /> : "—"}</td>
                    <td className={td}>{roas(m.metrics.roas)}</td>
                    <td className={td}>
                      {pct(m.tacosPct)}
                      {m.totalSales !== null ? <span className="block text-xs text-muted">of {money(m.totalSales)}</span> : null}
                    </td>
                    <td className={td}>{pct(m.metrics.ctrPct)}</td>
                    <td className={td}>{m.metrics.cpc === null ? "—" : rs(m.metrics.cpc)}</td>
                    <td className={td}>{pct(m.metrics.cvrPct)}</td>
                    <td className={`${td} ${m.wastedSpend ? "font-semibold text-red-700" : ""}`}>{m.source ? money(m.wastedSpend) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {totals.wastedSpend ? (
            <p className="border-t border-line px-6 py-3 text-sm text-navy-800">
              <strong>{money(totals.wastedSpend)}</strong> ({pct(totals.wastedSharePct)} of ad spend) went on{" "}
              {hasTerms ? "search terms with clicks but no orders, listed below as negatives" : "campaigns with no sales"}.
            </p>
          ) : null}
        </Card>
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

      {terms.counted ? (
        <>
          <Card className="mb-6">
            <CardHeader
              title={`Search terms to add as negatives (${n(terms.negate.length)})`}
              description={`${settings.negateMinClicks}+ clicks or ${rs(settings.negateMinSpend)}+ spend and no order. Add them as negative exact (or negative product target) in the same campaign. Highest spend first.`}
            />
            <TermTable rows={terms.negate} target={target} empty="None: no search term spent past your limits without an order." />
          </Card>
          <Card className="mb-6">
            <CardHeader title={`Search terms to scale (${n(terms.scale.length)})`} description={`${settings.scaleMinOrders}+ orders at an ACoS of ${Math.round(target * SCALE_ACOS_SHARE * 10) / 10}% or less. Terms not yet in an exact match: add them as exact keywords with their own bid. Most ad sales first.`} />
            <TermTable rows={terms.scale} target={target} empty="None yet: no search term has enough orders at a low ACoS." />
          </Card>
          <Card className="mb-6">
            <CardHeader title={`Search terms above target ACoS (${n(terms.reduceBid.length)})`} description={`Selling, but at more than your ${target}% target. Lower the bid on the keyword or target behind them. Highest spend first.`} />
            <TermTable rows={terms.reduceBid} target={target} empty="None: every selling search term is within your target ACoS." />
          </Card>
        </>
      ) : null}

      {campaigns.length ? (
        <Card className="mb-6">
          <CardHeader title="Campaigns" description="Highest spend first. Numbers come from one report per marketplace, so nothing is counted twice." />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className={th}>Campaign</th>
                  <th scope="col" className={th}>Verdict</th>
                  <th scope="col" className={thr}>Impressions</th>
                  <th scope="col" className={thr}>Clicks</th>
                  <th scope="col" className={thr}>Spend</th>
                  <th scope="col" className={thr}>Orders</th>
                  <th scope="col" className={thr}>Ad sales</th>
                  <th scope="col" className={thr}>ACoS</th>
                  <th scope="col" className={thr}>ROAS</th>
                  <th scope="col" className={thr}>CPC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {campaigns.slice(0, 60).map((c) => (
                  <tr key={`${c.marketplace}-${c.campaign}`} className="align-top hover:bg-canvas/60">
                    <td className="max-w-[280px] px-3 py-3">
                      <span className="font-medium text-navy-900">{c.campaign}</span>
                      <span className="block text-xs text-muted">
                        {MK_SHORT[c.marketplace]}
                        {c.adGroups ? ` · ${c.adGroups} ad group${c.adGroups === 1 ? "" : "s"}` : ""}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={STATUS_TONE[c.status]}>{ADS_STATUS_LABELS[c.status]}</Badge>
                    </td>
                    <td className={td}>{n(c.metrics.impressions)}</td>
                    <td className={td}>{n(c.metrics.clicks)}</td>
                    <td className={td}>{money(c.metrics.spend)}</td>
                    <td className={td}>{n(c.metrics.orders)}</td>
                    <td className={td}>{money(c.metrics.sales)}</td>
                    <td className={td}>
                      <AcosCell m={c.metrics} target={target} />
                    </td>
                    <td className={td}>{roas(c.metrics.roas)}</td>
                    <td className={td}>{c.metrics.cpc === null ? "—" : rs(c.metrics.cpc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {skus.length ? (
        <Card className="mb-6">
          <CardHeader title="Advertised SKUs" description="From the advertised product report. TACoS and the ads share of sales need the total sales file for the same marketplace." />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className={th}>SKU</th>
                  <th scope="col" className={th}>Verdict</th>
                  <th scope="col" className={thr}>Clicks</th>
                  <th scope="col" className={thr}>Spend</th>
                  <th scope="col" className={thr}>Orders</th>
                  <th scope="col" className={thr}>Ad sales</th>
                  <th scope="col" className={thr}>ACoS</th>
                  <th scope="col" className={thr}>Conversion</th>
                  <th scope="col" className={thr}>All sales</th>
                  <th scope="col" className={thr}>TACoS</th>
                  <th scope="col" className={thr}>From ads</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {skus.slice(0, 100).map((s) => (
                  <tr key={`${s.marketplace}-${s.sku}`} className="align-top hover:bg-canvas/60">
                    <td className="max-w-[240px] px-3 py-3">
                      <span className="font-medium text-navy-900">{s.sku}</span>
                      <span className="block truncate text-xs text-muted" title={s.name ?? ""}>
                        {MK_SHORT[s.marketplace]}
                        {s.name ? ` · ${s.name}` : ""}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={STATUS_TONE[s.status]}>{ADS_STATUS_LABELS[s.status]}</Badge>
                    </td>
                    <td className={td}>{n(s.metrics.clicks)}</td>
                    <td className={td}>{money(s.metrics.spend)}</td>
                    <td className={td}>{n(s.metrics.orders)}</td>
                    <td className={td}>{money(s.metrics.sales)}</td>
                    <td className={td}>
                      <AcosCell m={s.metrics} target={target} />
                    </td>
                    <td className={td}>{pct(s.metrics.cvrPct)}</td>
                    <td className={td}>{s.totalSales === null ? "—" : money(s.totalSales)}</td>
                    <td className={td}>{pct(s.tacosPct)}</td>
                    <td className={td}>{pct(s.adSalesSharePct)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line px-6 py-3 text-xs text-muted">
            A SKU with good ACoS but low conversion often needs a better listing (images, title, price, reviews) before more ad budget.
          </p>
        </Card>
      ) : null}

      <Card className="mb-6">
        <CardHeader
          title="Ads recommendations"
          description="Claude reads the numbers above and writes the actions and budget plan. It doesn't calculate anything itself."
          action={report ? <Badge tone={report.stale ? "amber" : "green"}>{report.stale ? "Numbers changed since this report" : `Written ${formatDateTime(report.updatedAt)}`}</Badge> : null}
        />
        <CardBody className="space-y-6">
          {report ? (
            <>
              <div>
                <p className="font-display text-lg font-bold text-navy-900">{report.content.headline}</p>
                <p className="mt-2">
                  <Badge tone={HEALTH[report.content.health].tone}>Ads health: {HEALTH[report.content.health].label}</Badge>
                </p>
              </div>
              <List title="Key findings" items={report.content.summary} />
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
                            · {ACTION_LABELS[a.action]} · {MK_SHORT[a.marketplace]}
                          </span>
                          <p className="text-navy-800">{a.note}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <div>
                <h3 className="text-sm font-semibold text-navy-900">Budget plan</h3>
                <p className="mt-2 text-sm text-navy-800">{report.content.budget_plan}</p>
              </div>
              <div className="grid gap-6 md:grid-cols-2">
                <List title="Risks" items={report.content.risks} />
                <List title="Missing data" items={report.content.data_gaps} />
              </div>
              <p className="text-xs text-muted">Written by {report.model ?? "Claude"}. Check the numbers in the tables above before changing bids or budgets.</p>
            </>
          ) : (
            <p className="text-sm text-muted">No recommendations yet. Upload at least one ad report first; the search term report gives the most useful advice.</p>
          )}
          {ws.canWrite ? (
            isClaudeConfigured() ? (
              hasAds ? (
                <AdsReportButton brandId={brand.id} hasReport={Boolean(report)} stale={report?.stale ?? false} />
              ) : null
            ) : (
              <p className="text-sm text-amber-700">AI recommendations are off: add ANTHROPIC_API_KEY on the server. The numbers and search term lists above still work.</p>
            )
          ) : null}
        </CardBody>
      </Card>

      {ws.canWrite ? (
        <Card id="upload" className="mb-6 scroll-mt-6">
          <CardHeader title="Upload an ad report" description="Excel or CSV. ElevanX guesses the marketplace and report type; check both before saving." />
          <CardBody>
            <AdsUploader brandId={brand.id} />
          </CardBody>
        </Card>
      ) : null}

      {uploads.length ? (
        <Card className="mb-6">
          <CardHeader title="Uploaded reports" description="One report of each type per marketplace is kept; uploading a newer one replaces it." />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">File</th>
                  <th scope="col" className="px-6 py-3 font-medium">Type</th>
                  <th scope="col" className="px-6 py-3 font-medium">Covers</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">Lines</th>
                  <th scope="col" className="px-6 py-3 text-right font-medium">Spend / sales</th>
                  <th scope="col" className="px-6 py-3 font-medium">Uploaded</th>
                  {ws.canWrite ? (
                    <th scope="col" className="px-6 py-3">
                      <span className="sr-only">Remove</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {uploads.map((u) => (
                  <tr key={u.id}>
                    <td className="max-w-[260px] truncate px-6 py-3 font-medium" title={u.file_name}>
                      {u.file_name}
                    </td>
                    <td className="px-6 py-3">
                      {MK_SHORT[u.marketplace]} · {ADS_REPORT_TYPE_LABELS[u.report_type]}
                    </td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{u.period_start ? `${formatDate(u.period_start)} – ${formatDate(u.period_end!)}` : "—"}</td>
                    <td className="px-6 py-3 text-right tabular-nums">{n(u.row_count)}</td>
                    <td className="whitespace-nowrap px-6 py-3 text-right tabular-nums">{u.report_type === "total_sales" ? money(u.sales) : `${money(u.spend)} / ${money(u.sales)}`}</td>
                    <td className="whitespace-nowrap px-6 py-3 text-muted">{formatDateTime(u.created_at)}</td>
                    {ws.canWrite ? (
                      <td className="px-6 py-3 text-right">
                        <DeleteAdsUploadButton id={u.id} fileName={u.file_name} />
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
        <CardHeader title="Ad settings" description={`Used for this brand's verdicts and search term lists.${data.settingsSaved ? "" : " These are the defaults; set the target ACoS to match the brand's margin."}`} />
        <CardBody>
          <AdsSettingsForm brandId={brand.id} settings={settings} disabled={!ws.canWrite} />
        </CardBody>
      </Card>
    </>
  );
}
