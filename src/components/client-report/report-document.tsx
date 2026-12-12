import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, Info } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Logo } from "@/components/ui/logo";
import { AreaScores } from "@/components/audits/report";
import { CategoryScores } from "@/components/audits/website-report";
import { MarketplaceLeakageView } from "@/components/audits/marketplace-leakage";
import { cn } from "@/lib/cn";
import { countryName } from "@/lib/domain/constants";
import { formatDate, formatNumber } from "@/lib/domain/format";
import { LAUNCH_AREA_KEYS, LAUNCH_AREA_LABELS, LAUNCH_MARKETPLACE_LABELS } from "@/lib/validation/launch-readiness";
import {
  SECTION_LABELS,
  headlineKpis,
  includedSections,
  openingSummary,
  topPriorities,
  type ClientReportData,
  type Kpi,
  type Priority,
  type ReportSection,
} from "@/lib/domain/client-report";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const pct = (v: number | null) => (v === null ? "–" : `${v}%`);

const KPI_TONE: Record<Kpi["tone"], { ink: string; Icon: typeof Info; word: string }> = {
  good: { ink: "text-emerald-700", Icon: CheckCircle2, word: "Healthy" },
  warn: { ink: "text-amber-700", Icon: Info, word: "Needs work" },
  bad: { ink: "text-red-700", Icon: AlertTriangle, word: "Act now" },
  neutral: { ink: "text-muted", Icon: CircleDashed, word: "No score" },
};

const URGENCY: Record<Priority["urgency"], { label: string; tone: BadgeTone }> = {
  0: { label: "Do first", tone: "red" },
  1: { label: "Next", tone: "amber" },
  2: { label: "Later", tone: "neutral" },
};

const HEALTH_TONE: Record<string, BadgeTone> = {
  good: "green",
  efficient: "green",
  watch: "blue",
  at_risk: "amber",
  critical: "red",
  wasting: "red",
  unclear: "neutral",
};
const HEALTH_LABEL: Record<string, string> = {
  good: "Good",
  efficient: "Efficient",
  watch: "Watch",
  at_risk: "At risk",
  critical: "Critical",
  wasting: "Wasting spend",
  unclear: "Not enough data",
};
/** Where a research point comes from, as a short note after it. */
const BASIS_NOTE: Record<"data" | "web" | "estimate", (ids: number[]) => string> = {
  data: () => " (from the brand's data)",
  web: (ids) => ` (sources ${ids.map((i) => `[${i}]`).join(" ")})`,
  estimate: () => " (AI estimate)",
};
const STANCE_LABEL: Record<string, string> = { premium: "Premium", mid_market: "Mid-market", value: "Value", mixed: "Mixed", unclear: "Unclear" };

function Section({ n, id, title, subtitle, children }: { n: number; id: ReportSection; title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <section id={`section-${id}`} className="scroll-mt-24 rounded-2xl border border-line/80 bg-surface shadow-card print:shadow-none">
      <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line/80 px-6 py-5 print:break-after-avoid">
        <div className="flex items-baseline gap-3">
          <span className="font-display text-sm font-extrabold tabular-nums text-brand-500">{String(n).padStart(2, "0")}</span>
          <h2 className="font-display text-lg font-bold tracking-tight text-navy-900">{title}</h2>
        </div>
        {subtitle ? <p className="text-xs text-muted">{subtitle}</p> : null}
      </header>
      <div className="space-y-5 px-6 py-5">{children}</div>
    </section>
  );
}

function Figures({ items }: { items: { label: string; value: ReactNode; tone?: "bad" | "warn" | "good" }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 print:grid-cols-4 print:break-inside-avoid">
      {items.map((f) => (
        <div key={f.label} className="rounded-xl bg-canvas px-3.5 py-3">
          <dt className="text-xs text-muted">{f.label}</dt>
          <dd
            className={cn(
              "mt-0.5 font-display text-xl font-extrabold tabular-nums",
              f.tone === "bad" ? "text-red-700" : f.tone === "warn" ? "text-amber-700" : f.tone === "good" ? "text-emerald-700" : "text-navy-900",
            )}
          >
            {f.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Bullets({ title, items }: { title?: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      {title ? <h3 className="mb-2 text-sm font-semibold text-navy-900">{title}</h3> : null}
      <ul className="list-disc space-y-1 pl-5 text-sm text-navy-800">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

function Headline({ text, badge }: { text: string; badge?: ReactNode }) {
  return (
    <div className="rounded-xl border-l-4 border-brand-500 bg-brand-50/60 px-4 py-3">
      <p className="font-display text-base font-bold text-navy-900">{text}</p>
      {badge ? <div className="mt-2">{badge}</div> : null}
    </div>
  );
}

function StaleNote({ stale }: { stale: boolean }) {
  return stale ? <p className="text-xs text-amber-700 print:hidden">The numbers changed after this AI summary was written. Refresh it on the agent&apos;s page before sending.</p> : null;
}

export function ClientReportDocument({ data }: { data: ClientReportData }) {
  const sections = includedSections(data);
  const kpis = headlineKpis(data);
  const priorities = topPriorities(data);
  const number = (s: ReportSection) => sections.indexOf(s) + 2;

  return (
    <article className="space-y-6 print:space-y-5">
      {/* Cover */}
      <header className="surface-hero relative overflow-hidden rounded-3xl px-6 py-8 text-white shadow-lift sm:px-10 sm:py-10 print:rounded-2xl print:shadow-none">
        <div aria-hidden className="grid-texture pointer-events-none absolute inset-0" />
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 size-72 rounded-full bg-brand-500/25 blur-3xl" />
        <div className="relative">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Logo inverted />
            <p className="text-xs text-slate-300">{formatDate(data.generatedAt)}</p>
          </div>
          <p className="eyebrow mt-10 inline-flex items-center gap-2 text-brand-300">
            <span className="size-1.5 rounded-full bg-brand-400" aria-hidden />
            Growth report
          </p>
          <h1 className="mt-2 font-display text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">{data.brand.name}</h1>
          <p className="mt-2 text-sm text-slate-300">
            {data.brand.category} · {countryName(data.brand.country)}
            {data.brand.website_url ? ` · ${data.brand.website_url.replace(/^https?:\/\//, "").replace(/\/$/, "")}` : ""}
          </p>
          <p className="mt-6 max-w-3xl text-base leading-relaxed text-slate-200">{openingSummary(data)}</p>
          <p className="mt-6 text-xs text-slate-400">Prepared by {data.preparedBy}{/elevanx/i.test(data.preparedBy) ? "" : " with ElevanX"}</p>
        </div>
      </header>

      {kpis.length ? (
        <dl className={cn("grid gap-3", kpis.length >= 4 ? "grid-cols-2 lg:grid-cols-5 print:grid-cols-5" : "grid-cols-2 sm:grid-cols-3")}>
          {kpis.map((k) => {
            const tone = KPI_TONE[k.tone];
            return (
              <div key={k.key} className="rounded-2xl border border-line/80 bg-surface p-4 shadow-card print:break-inside-avoid print:shadow-none">
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted">{k.label}</dt>
                <dd className="mt-2 font-display text-2xl font-extrabold tabular-nums tracking-tight text-navy-900">{k.value}</dd>
                <dd className={cn("mt-1 inline-flex items-center gap-1 text-xs font-semibold", tone.ink)}>
                  <tone.Icon className="size-3.5" aria-hidden /> {tone.word}
                </dd>
                <dd className="mt-1 text-xs text-muted">{k.hint}</dd>
              </div>
            );
          })}
        </dl>
      ) : null}

      {priorities.length ? (
        <section className="rounded-2xl border border-line/80 bg-surface shadow-card print:shadow-none">
          <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line/80 px-6 py-5">
            <div className="flex items-baseline gap-3">
              <span className="font-display text-sm font-extrabold tabular-nums text-brand-500">01</span>
              <h2 className="font-display text-lg font-bold tracking-tight text-navy-900">Top priorities</h2>
            </div>
            <p className="text-xs text-muted">The highest-value fixes from every area, most urgent first</p>
          </header>
          <ol className="divide-y divide-line">
            {priorities.map((p, i) => (
              <li key={i} className="flex gap-4 px-6 py-4 print:break-inside-avoid">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-navy-900 font-display text-xs font-bold text-white">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-navy-900">{p.title}</p>
                    <Badge tone={URGENCY[p.urgency].tone}>{URGENCY[p.urgency].label}</Badge>
                    <span className="text-xs text-muted">{SECTION_LABELS[p.area]}</span>
                  </div>
                  <p className="mt-1 text-sm text-navy-800">{p.detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {data.audit ? (
        <Section n={number("audit")} id="audit" title={data.audit.version === 2 ? "Website audit" : "Brand health audit"} subtitle={`${data.audit.report.audit_type === "advanced" ? "Advanced" : "Basic"} audit · ${formatDate(data.audit.completedAt)}`}>
          <div className="grid gap-6 md:grid-cols-5 print:grid-cols-5">
            <div className="md:col-span-2 print:col-span-2">
              <p className="font-display text-5xl font-extrabold leading-none text-navy-900">
                {data.audit.score ?? "–"}
                <span className="text-xl font-bold text-muted">/100</span>
              </p>
              <p className="mt-3 text-sm leading-relaxed text-navy-800">{data.audit.report.summary}</p>
            </div>
            <div className="md:col-span-3 print:col-span-3">
              {data.audit.version === 2 ? <CategoryScores categories={data.audit.report.categories} /> : <AreaScores areas={data.audit.report.areas} />}
            </div>
          </div>
          <Bullets
            title="Biggest problems found"
            items={
              data.audit.version === 2
                ? data.audit.problems.map((f) => `${f.title}.${f.recommendation ? ` ${f.recommendation}` : ""}`)
                : Object.values(data.audit.report.areas)
                    .flatMap((a) => a.findings)
                    .filter((f) => f.severity === "critical" || f.severity === "high")
                    .slice(0, 6)
                    .map((f) => `${f.title}. ${f.recommendation}`)
            }
          />
        </Section>
      ) : null}

      {data.launch ? (
        <Section n={number("launch")} id="launch" title="Launch readiness" subtitle={`Launch audit · ${formatDate(data.launch.completedAt)}`}>
          <div className="grid gap-6 md:grid-cols-5 print:grid-cols-5">
            <div className="md:col-span-2 print:col-span-2">
              <p className="font-display text-5xl font-extrabold leading-none text-navy-900">
                {data.launch.score ?? "–"}
                <span className="text-xl font-bold text-muted">/100</span>
              </p>
              {data.launch.report.ready_in_weeks !== null ? (
                <p className="mt-2 text-sm font-semibold text-brand-700">Ready to list in about {data.launch.report.ready_in_weeks} weeks</p>
              ) : null}
              <p className="mt-3 text-sm leading-relaxed text-navy-800">{data.launch.report.summary}</p>
            </div>
            <div className="md:col-span-3 print:col-span-3">
              <AreaScores areas={data.launch.report.areas} keys={LAUNCH_AREA_KEYS} labels={LAUNCH_AREA_LABELS} />
            </div>
          </div>
          {data.launch.report.channel_plan.length ? (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-navy-900">Where to launch</h3>
              <ul className="grid gap-3 sm:grid-cols-2">
                {[...data.launch.report.channel_plan]
                  .sort((a, b) => a.recommended_order - b.recommended_order)
                  .slice(0, 4)
                  .map((c) => (
                    <li key={c.marketplace} className="rounded-xl border border-line px-4 py-3 text-sm print:break-inside-avoid">
                      <p className="font-semibold text-navy-900">
                        {c.recommended_order}. {LAUNCH_MARKETPLACE_LABELS[c.marketplace]}
                      </p>
                      <p className="mt-1 text-navy-800">{c.reason}</p>
                    </li>
                  ))}
              </ul>
            </div>
          ) : null}
        </Section>
      ) : null}

      {data.performance ? (
        <Section
          n={number("performance")}
          id="performance"
          title="Marketplace performance"
          subtitle={data.performance.totals.asOf ? `Sales per 30 days, up to ${formatDate(data.performance.totals.asOf)}, against the period before` : "Account health and ratings"}
        >
          {data.performance.totals.monthlyRevenue !== null ? (
            <Figures
              items={[
                { label: "Sales / 30 days", value: inr(data.performance.totals.monthlyRevenue) },
                {
                  label: "Change",
                  value: data.performance.totals.revenueChangePct === null ? "–" : `${data.performance.totals.revenueChangePct > 0 ? "+" : ""}${data.performance.totals.revenueChangePct}%`,
                  tone: data.performance.totals.revenueChangePct === null ? undefined : data.performance.totals.revenueChangePct < 0 ? "bad" : "good",
                },
                { label: "Units / 30 days", value: formatNumber(Math.round(data.performance.totals.monthlyUnits)) },
                { label: "Return rate", value: pct(data.performance.totals.returnRatePct), tone: (data.performance.totals.returnRatePct ?? 0) >= 8 ? "warn" : undefined },
              ]}
            />
          ) : null}
          {data.performance.marketplaces.length ? (
            <ul className="space-y-1 text-sm text-navy-800">
              {data.performance.marketplaces.map((m) => (
                <li key={m.marketplace}>
                  <span className="font-semibold text-navy-900">{m.marketplace === "amazon" ? "Amazon" : "Flipkart"}:</span>{" "}
                  {m.monthlyRevenue === null ? "units only" : `${inr(m.monthlyRevenue)} a month`}
                  {m.revenueChangePct !== null ? ` (${m.revenueChangePct > 0 ? "+" : ""}${m.revenueChangePct}%)` : ""}
                  {m.conversionPct !== null ? ` · conversion ${m.conversionPct}%` : ""}
                  {m.buyBoxPct !== null ? ` · buy box ${m.buyBoxPct}%` : ""}
                  {m.returnRatePct !== null ? ` · returns ${m.returnRatePct}%` : ""}
                </li>
              ))}
            </ul>
          ) : null}
          {data.performance.healthAlerts.length ? (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-navy-900">Account health</h3>
              <ul className="divide-y divide-line rounded-xl border border-line">
                {data.performance.healthAlerts.map((a, i) => (
                  <li key={i} className="flex items-start gap-3 px-4 py-2.5 text-sm print:break-inside-avoid">
                    <Badge tone={a.level === "attention" ? "red" : "amber"}>{a.level === "attention" ? "Act now" : "Watch"}</Badge>
                    <p className="min-w-0 flex-1 text-navy-800">
                      <span className="font-semibold text-navy-900">{a.marketplace === "amazon" ? "Amazon" : "Flipkart"}</span> {a.metric} {a.value}, should be {a.limit}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {data.performance.report ? (
            <>
              <Headline text={data.performance.report.content.headline} />
              <Bullets title="Key findings" items={data.performance.report.content.summary} />
              <Bullets title="Going well" items={data.performance.report.content.wins} />
              <StaleNote stale={data.performance.report.stale} />
            </>
          ) : (
            <Bullets
              title="Biggest changes"
              items={[...data.performance.decliners, ...data.performance.growers].map(
                (s) =>
                  `${s.sku} on ${s.marketplace === "amazon" ? "Amazon" : "Flipkart"}: ${(s.revenueChange ?? 0) < 0 ? "down" : "up"} ${inr(Math.abs(s.revenueChange ?? 0))} a month${s.revenueChangePct !== null ? ` (${s.revenueChangePct > 0 ? "+" : ""}${s.revenueChangePct}%)` : ""}`,
              )}
            />
          )}
        </Section>
      ) : null}

      {data.leakage ? (
        <Section n={number("leakage")} id="leakage" title="Marketplace sales leakage" subtitle="From the brand's own Amazon and Flipkart reports, scaled to 30 days">
          <MarketplaceLeakageView leakage={data.leakage} limit={8} />
        </Section>
      ) : null}

      {data.catalogue ? (
        <Section n={number("catalogue")} id="catalogue" title="Catalogue and listings" subtitle={`${data.catalogue.fileName} · ${formatDate(data.catalogue.createdAt)}`}>
          <Figures
            items={[
              { label: "SKUs analysed", value: formatNumber(data.catalogue.summary.skuCount) },
              { label: "Average readiness", value: `${data.catalogue.summary.averageReadiness}/100`, tone: data.catalogue.summary.averageReadiness >= 75 ? "good" : data.catalogue.summary.averageReadiness >= 50 ? "warn" : "bad" },
              { label: "Ready to list", value: formatNumber(data.catalogue.summary.readyToList) },
              { label: "Need urgent fixes", value: formatNumber(data.catalogue.summary.critical), tone: data.catalogue.summary.critical ? "bad" : "good" },
            ]}
          />
          {data.catalogue.insights ? <p className="text-sm leading-relaxed text-navy-800">{data.catalogue.insights.overview}</p> : null}
          <Bullets
            title="Most common listing problems"
            items={[...data.catalogue.summary.issues]
              .sort((a, b) => b.count - a.count)
              .slice(0, 5)
              .map((i) => `${i.title} (${formatNumber(i.count)} SKU${i.count === 1 ? "" : "s"}). ${i.fix}`)}
          />
          {data.catalogue.listings.written ? (
            <p className="rounded-xl bg-canvas px-4 py-3 text-sm text-navy-800">
              ElevanX has written new marketplace listing content for <strong>{formatNumber(data.catalogue.listings.written)}</strong> SKU
              {data.catalogue.listings.written === 1 ? "" : "s"}, <strong>{formatNumber(data.catalogue.listings.approved)}</strong> approved and ready to upload.
            </p>
          ) : null}
        </Section>
      ) : null}

      {data.pricing ? (
        <Section n={number("pricing")} id="pricing" title="Pricing and margins" subtitle={`Margin after GST, marketplace fees and costs · target ${data.pricing.targetMarginPct}%`}>
          <Figures
            items={[
              { label: "Avg margin on Amazon", value: pct(data.pricing.summary.averageMarginPct.amazon) },
              { label: "Avg margin on Flipkart", value: pct(data.pricing.summary.averageMarginPct.flipkart) },
              {
                label: "Loss-making listings",
                value: formatNumber(data.pricing.summary.lossMaking.amazon + data.pricing.summary.lossMaking.flipkart),
                tone: data.pricing.summary.lossMaking.amazon + data.pricing.summary.lossMaking.flipkart ? "bad" : "good",
              },
              { label: "Below target margin", value: formatNumber(data.pricing.summary.belowTarget.amazon + data.pricing.summary.belowTarget.flipkart) },
            ]}
          />
          <p className="text-xs text-muted">
            {formatNumber(data.pricing.summary.withCost)} of {formatNumber(data.pricing.summary.skuCount)} SKUs have costs; {formatNumber(data.pricing.summary.withCompetitors)} have competitor prices.
            Suggested moves: raise {data.pricing.summary.actions.raise}, lower {data.pricing.summary.actions.lower}, keep {data.pricing.summary.actions.keep}.
          </p>
          {data.pricing.lossMakers.length ? (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-navy-900">Selling at a loss today</h3>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="py-2 pr-3 font-medium">SKU</th>
                    <th scope="col" className="py-2 pr-3 font-medium">Marketplace</th>
                    <th scope="col" className="py-2 pr-3 text-right font-medium">Loss per order</th>
                    <th scope="col" className="py-2 text-right font-medium">Break-even price</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.pricing.lossMakers.slice(0, 6).map((l) => (
                    <tr key={`${l.sku}-${l.marketplace}`} className="print:break-inside-avoid">
                      <td className="max-w-[280px] py-2 pr-3">
                        <span className="font-medium text-navy-900">{l.sku}</span>
                        <span className="block truncate text-xs text-muted">{l.name}</span>
                      </td>
                      <td className="py-2 pr-3">{l.marketplace === "amazon" ? "Amazon" : "Flipkart"}</td>
                      <td className="py-2 pr-3 text-right font-semibold tabular-nums text-red-700">{inr(-l.profit)}</td>
                      <td className="py-2 text-right tabular-nums">{l.breakEven === null ? "–" : inr(l.breakEven)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {data.pricing.report ? (
            <>
              <Headline text={data.pricing.report.content.headline} badge={<Badge tone="navy">Positioning: {STANCE_LABEL[data.pricing.report.content.positioning.stance]}</Badge>} />
              <p className="text-sm text-navy-800">{data.pricing.report.content.positioning.explanation}</p>
              <div className="grid gap-6 md:grid-cols-2 print:grid-cols-2">
                <Bullets title="Opportunities" items={data.pricing.report.content.opportunities} />
                <Bullets title="Risks" items={data.pricing.report.content.risks} />
              </div>
              <StaleNote stale={data.pricing.report.stale} />
            </>
          ) : null}
        </Section>
      ) : null}

      {data.inventory ? (
        <Section
          n={number("inventory")}
          id="inventory"
          title="Inventory and stock"
          subtitle={[data.inventory.stockAsOf ? `Stock as of ${formatDate(data.inventory.stockAsOf)}` : null, data.inventory.summary.salesFrom && data.inventory.summary.salesTo ? `sales ${formatDate(data.inventory.summary.salesFrom)} – ${formatDate(data.inventory.summary.salesTo)}` : null]
            .filter(Boolean)
            .join(" · ")}
        >
          <Figures
            items={[
              { label: "Out of stock", value: formatNumber(data.inventory.summary.statusCounts.out_of_stock), tone: data.inventory.summary.statusCounts.out_of_stock ? "bad" : "good" },
              { label: "Will run out soon", value: formatNumber(data.inventory.summary.statusCounts.critical), tone: data.inventory.summary.statusCounts.critical ? "bad" : "good" },
              { label: "Stock value", value: data.inventory.summary.stockValue ? inr(data.inventory.summary.stockValue) : "–" },
              { label: "Aged stock (180+ days)", value: data.inventory.summary.agedValue ? inr(data.inventory.summary.agedValue) : formatNumber(data.inventory.summary.agedUnits), tone: data.inventory.summary.agedUnits ? "warn" : undefined },
            ]}
          />
          {data.inventory.report ? (
            <>
              <Headline
                text={data.inventory.report.content.headline}
                badge={<Badge tone={HEALTH_TONE[data.inventory.report.content.health]}>Stock health: {HEALTH_LABEL[data.inventory.report.content.health]}</Badge>}
              />
              <Bullets title="Key findings" items={data.inventory.report.content.summary} />
              <StaleNote stale={data.inventory.report.stale} />
            </>
          ) : null}
          {data.inventory.alerts.length ? (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-navy-900">Stock alerts</h3>
              <ul className="divide-y divide-line rounded-xl border border-line">
                {data.inventory.alerts.slice(0, 8).map((a, i) => (
                  <li key={i} className="flex items-start gap-3 px-4 py-2.5 text-sm print:break-inside-avoid">
                    <Badge tone={a.severity === "high" ? "red" : a.severity === "medium" ? "amber" : "neutral"}>{a.severity === "high" ? "Urgent" : a.severity === "medium" ? "Soon" : "Watch"}</Badge>
                    <p className="min-w-0 flex-1 text-navy-800">
                      <span className="font-semibold text-navy-900">{a.sku}</span> {a.message}
                    </p>
                  </li>
                ))}
              </ul>
              {data.inventory.alerts.length > 8 ? <p className="mt-2 text-xs text-muted">and {data.inventory.alerts.length - 8} more alerts.</p> : null}
            </div>
          ) : null}
        </Section>
      ) : null}

      {data.ads ? (
        <Section
          n={number("ads")}
          id="ads"
          title="Ads and performance"
          subtitle={`${data.ads.period ? `${formatDate(data.ads.period.from)} – ${formatDate(data.ads.period.to)} · ` : ""}target ACoS ${data.ads.targetAcosPct}%`}
        >
          <Figures
            items={[
              { label: "Ad spend", value: inr(data.ads.totals.spend) },
              { label: "Ad sales", value: inr(data.ads.totals.sales) },
              {
                label: "ACoS / ROAS",
                value: `${pct(data.ads.totals.acosPct)} · ${data.ads.totals.roas === null ? "–" : `${data.ads.totals.roas.toFixed(1)}×`}`,
                tone: data.ads.totals.acosPct !== null && data.ads.totals.acosPct > data.ads.targetAcosPct ? "bad" : undefined,
              },
              { label: "Wasted spend", value: inr(data.ads.totals.wastedSpend), tone: data.ads.totals.wastedSpend ? "bad" : "good" },
            ]}
          />
          <p className="text-xs text-muted">
            {data.ads.totals.tacosPct !== null ? `TACoS (ad spend ÷ all sales) ${data.ads.totals.tacosPct}%. ` : ""}
            {data.ads.negatives ? `${formatNumber(data.ads.negatives)} search terms to block as negatives. ` : ""}
            {data.ads.toScale ? `${formatNumber(data.ads.toScale)} search terms worth scaling.` : ""}
          </p>
          {data.ads.report ? (
            <>
              <Headline text={data.ads.report.content.headline} badge={<Badge tone={HEALTH_TONE[data.ads.report.content.health]}>Ads health: {HEALTH_LABEL[data.ads.report.content.health]}</Badge>} />
              <Bullets title="Key findings" items={data.ads.report.content.summary} />
              <div>
                <h3 className="mb-2 text-sm font-semibold text-navy-900">Budget plan</h3>
                <p className="text-sm text-navy-800">{data.ads.report.content.budget_plan}</p>
              </div>
              <StaleNote stale={data.ads.report.stale} />
            </>
          ) : null}
        </Section>
      ) : null}

      {data.research ? (
        <Section
          n={number("research")}
          id="research"
          title="Market research"
          subtitle={`${formatDate(data.research.updatedAt)} · ${data.research.webResearch ? `with web research (${data.research.sources.length} sources)` : "from the brand's data"}`}
        >
          <Headline
            text={data.research.report.headline}
            badge={
              <span className="flex flex-wrap gap-2">
                <Badge tone="blue">Demand: {data.research.report.demand}</Badge>
                <Badge tone="blue">Competition: {data.research.report.competition}</Badge>
              </span>
            }
          />
          <Bullets title="Category landscape" items={data.research.report.landscape.map((p) => `${p.point}${BASIS_NOTE[p.basis](p.source_ids)}`)} />
          <p className="text-sm text-navy-800">
            <span className="font-semibold">Price positioning: </span>
            {data.research.report.price_positioning}
          </p>
          {data.research.report.competitors.length ? (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-navy-900">Competitor shortlist</h3>
              <ul className="grid gap-2 text-sm sm:grid-cols-2 print:grid-cols-2">
                {data.research.report.competitors.slice(0, 6).map((c) => (
                  <li key={c.name} className="rounded-xl border border-line p-3 print:break-inside-avoid">
                    <span className="font-semibold text-navy-900">{c.name}</span>
                    <span className="text-xs text-muted"> · {c.marketplaces.join(", ")}</span>
                    <p className="text-navy-800">{c.why_it_matters}</p>
                    <p className="text-xs text-muted">Gap: {c.gap}{BASIS_NOTE[c.basis](c.source_ids)}</p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          <Bullets title="Opportunities" items={data.research.report.opportunities.map((o) => `${o.title}: ${o.note}${BASIS_NOTE[o.basis](o.source_ids)}`)} />
          {data.research.sources.length ? (
            <div>
              <h3 className="mb-2 text-sm font-semibold text-navy-900">Sources</h3>
              <ol className="space-y-0.5 text-xs text-muted">
                {data.research.sources.map((s) => (
                  <li key={s.id} className="break-all">
                    [{s.id}] {s.title} · {s.url}
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          <StaleNote stale={data.research.stale} />
        </Section>
      ) : null}

      <footer className="flex flex-wrap items-center justify-between gap-4 border-t border-line pt-5 text-xs text-muted print:break-inside-avoid">
        <Logo className="scale-90" />
        <p className="max-w-xl text-right">
          Prepared by {data.preparedBy} on {formatDate(data.generatedAt)}. Figures come from the brand&apos;s own reports and ElevanX calculations; written summaries are AI-assisted.
        </p>
      </footer>
    </article>
  );
}
