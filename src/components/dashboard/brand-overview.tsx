import Link from "next/link";
import type { ReactNode } from "react";
import { AlertTriangle, Boxes, CheckCircle2, HeartPulse, IndianRupee, Megaphone, ScanSearch, Tags, TrendingUp } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/ui/stat-card";
import { cn } from "@/lib/cn";
import type { Workspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrandOverview } from "@/lib/services/brand-overview";
import {
  LEVEL_LABELS,
  agentHref,
  overviewTotals,
  rateBrand,
  sortByUrgency,
  type Area,
  type BrandRating,
  type BrandSnapshot,
  type Level,
  type Section,
} from "@/lib/domain/brand-overview";

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

const LEVEL_TONE: Record<Level, BadgeTone> = { attention: "red", watch: "amber", good: "green", no_data: "neutral" };

const AREA_LABEL: Record<Area, string> = { audit: "Audit", leakage: "Sales leakage", stock: "Stock", ads: "Ads", pricing: "Pricing", performance: "Performance" };

/** What each column says, and where to go, when a brand has no data for that agent yet. */
const EMPTY_CELL: Record<Area, string> = {
  audit: "Run an audit",
  leakage: "Upload seller reports",
  stock: "Upload stock reports",
  ads: "Upload ad reports",
  pricing: "Add costs in Pricing",
  performance: "Upload sales reports",
};

type Row = BrandSnapshot & { rating: BrandRating };

export async function BrandOverview({ ws }: { ws: Workspace }) {
  const brands = await getBrandOverview(await createClient(), ws);
  return brands.length ? <BrandOverviewView brands={brands} /> : null;
}

export function BrandOverviewView({ brands }: { brands: BrandSnapshot[] }) {
  const rows: Row[] = sortByUrgency(brands.map((b) => ({ ...b, rating: rateBrand(b) })));
  const t = overviewTotals(
    rows,
    rows.map((r) => r.rating),
  );
  const findings = rows.flatMap((r) => r.rating.findings.map((f) => ({ ...f, brand: r.name }))).sort((a, b) => (a.level === b.level ? 0 : a.level === "attention" ? -1 : 1));
  const anyData = rows.some((r) => r.rating.sectionsWithData > 0);

  return (
    <section aria-labelledby="brand-health-heading" className="mb-8">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="brand-health-heading" className="font-display text-lg font-bold tracking-tight text-navy-900">
            Brand health
          </h2>
          <p className="text-sm text-muted">
            {anyData
              ? `${plural(t.needsAttention, "brand")} of ${t.brands} need${t.needsAttention === 1 ? "s" : ""} attention. Figures come from the reports and audits in each agent.`
              : "Each brand's audit score, sales trend, sales leakage, stock, ads and pricing in one place, once you add data to the agents."}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
        <StatCard
          label="Marketplace sales / 30 days"
          value={t.performanceBrands ? rupees(t.marketplaceRevenue) : "—"}
          icon={TrendingUp}
          hint={
            t.performanceBrands
              ? t.marketplaceRevenueChangePct !== null
                ? `${t.marketplaceRevenueChangePct > 0 ? "Up" : "Down"} ${Math.abs(t.marketplaceRevenueChangePct)}% on the period before`
                : `Across ${plural(t.performanceBrands, "brand")} with sales reports`
              : "Upload Amazon or Flipkart sales reports"
          }
          href="/performance"
        />
        <StatCard
          label="Sales leakage a month"
          value={t.leakageBrands ? rupees(t.monthlyLeakage) : "—"}
          icon={IndianRupee}
          hint={t.leakageBrands ? `Across ${plural(t.leakageBrands, "brand")} with seller reports` : "Upload Amazon or Flipkart seller reports"}
          href="/audits/marketplace"
        />
        <StatCard
          label="SKUs at stock-out risk"
          value={t.stockBrands ? t.urgentStockSkus : "—"}
          icon={Boxes}
          hint={t.stockBrands ? `Out or running out, across ${plural(t.stockBrands, "brand")}` : "Upload stock and sales reports"}
          href="/inventory"
        />
        <StatCard
          label="Ad spend with no sales"
          value={t.adsBrands ? rupees(t.wastedAdSpend) : "—"}
          icon={Megaphone}
          hint={t.adsBrands ? `Of ${rupees(t.adSpend)} spend in the uploaded reports` : "Upload Amazon or Flipkart ad reports"}
          href="/ads"
        />
        <StatCard
          label="SKUs sold at a loss"
          value={t.pricingBrands ? t.lossMakingSkus : "—"}
          icon={Tags}
          hint={t.pricingBrands ? `${plural(t.belowTargetSkus, "SKU")} below margin target` : "Add SKU costs in Pricing"}
          href="/pricing"
        />
        <StatCard
          label="Average health score"
          value={t.averageAuditScore === null ? "—" : `${t.averageAuditScore}/100`}
          icon={HeartPulse}
          hint={t.auditedBrands ? `Latest audit of ${plural(t.auditedBrands, "brand")}` : "Run a brand health audit"}
          href="/audits"
        />
      </div>

      {anyData ? (
        <>
          <Card className="mt-6">
            <CardHeader title="Fix first" description="The most urgent issues across all brands, worked out from each agent's figures" />
            {findings.length ? (
              <ul className="grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0">
                {findings.slice(0, 8).map((f, i) => (
                  <li key={`${f.href}-${i}`} className="sm:border-b sm:border-line sm:odd:border-r">
                    <Link href={f.href} className="flex items-start gap-3 px-6 py-3.5 hover:bg-canvas/60">
                      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", f.level === "attention" ? "bg-red-500" : "bg-amber-500")} aria-hidden />
                      <span className="min-w-0 text-sm">
                        <span className="font-semibold text-navy-900">{f.brand}</span>
                        <span className="text-muted"> · {AREA_LABEL[f.area]}</span>
                        <span className="block text-navy-800">{f.text}</span>
                      </span>
                      <span className="sr-only">{f.level === "attention" ? "Needs attention" : "Keep an eye"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={CheckCircle2} title="Nothing urgent" description="No brand has an issue flagged by its audit, stock, ads, pricing or seller reports." />
            )}
          </Card>

          <Card className="mt-6">
            <CardHeader title="Brands at a glance" description="Click any figure to open that agent for the brand. Brands that need attention come first." />
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-sm">
                <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                    <th scope="col" className="px-4 py-3 font-medium">Health score</th>
                    <th scope="col" className="px-4 py-3 font-medium">Sales trend</th>
                    <th scope="col" className="px-4 py-3 font-medium">Sales leakage</th>
                    <th scope="col" className="px-4 py-3 font-medium">Stock</th>
                    <th scope="col" className="px-4 py-3 font-medium">Ads</th>
                    <th scope="col" className="px-4 py-3 font-medium">Pricing</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((r) => (
                    <BrandRow key={r.id} row={r} />
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      ) : (
        <Card className="mt-6">
          <EmptyState
            icon={ScanSearch}
            title="No agent data yet"
            description="Run a brand health audit, or upload a brand's seller, stock or ad reports. This overview fills in as each agent gets data."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <ButtonLink href="/audits">Run an audit</ButtonLink>
                <ButtonLink href="/audits/marketplace" variant="secondary">
                  Upload seller reports
                </ButtonLink>
              </div>
            }
          />
        </Card>
      )}
    </section>
  );
}

function BrandRow({ row: r }: { row: Row }) {
  const cell = (area: Area, s: Section<unknown>, ok: () => { main: ReactNode; sub?: ReactNode; tone?: "red" | "amber" | "green" }) => {
    const href = agentHref(area, r);
    if (s.state === "error")
      return (
        <span className="inline-flex items-center gap-1 text-xs text-red-700" title={s.message}>
          <AlertTriangle className="size-3.5" aria-hidden /> Couldn&apos;t load
        </span>
      );
    if (s.state === "empty")
      return (
        <Link href={href} className="text-xs text-muted underline-offset-2 hover:text-brand-600 hover:underline">
          {EMPTY_CELL[area]}
        </Link>
      );
    const { main, sub, tone } = ok();
    return (
      <Link href={href} className="group block">
        <span
          className={cn(
            "font-semibold tabular-nums group-hover:underline",
            tone === "red" ? "text-red-700" : tone === "amber" ? "text-amber-700" : tone === "green" ? "text-emerald-700" : "text-navy-900",
          )}
        >
          {main}
        </span>
        {sub ? <span className="block text-xs text-muted">{sub}</span> : null}
      </Link>
    );
  };
  const levelOf = (area: Area) => r.rating.findings.find((f) => f.area === area)?.level;
  const toneOf = (area: Area) => {
    const l = levelOf(area);
    return l === "attention" ? "red" : l === "watch" ? "amber" : "green";
  };

  return (
    <tr className="align-top hover:bg-canvas/60">
      <td className="px-6 py-3">
        <Link href={`/brands/${r.id}`} className="font-medium text-brand-600 hover:text-brand-700">
          {r.name}
        </Link>
        <span className="block text-xs text-muted">{r.category}</span>
        <Badge tone={LEVEL_TONE[r.rating.level]} className="mt-1.5">
          {LEVEL_LABELS[r.rating.level]}
        </Badge>
      </td>
      <td className="px-4 py-3">
        {cell("audit", r.audit, () => {
          const a = r.audit.state === "ok" ? r.audit.data : null;
          return a && a.score !== null
            ? { main: `${a.score}/100`, sub: `${a.type === "launch" ? "Launch readiness" : a.type === "advanced" ? "Advanced" : "Basic"} audit`, tone: toneOf("audit") }
            : { main: "No score", sub: "Audit had too little to assess" };
        })}
      </td>
      <td className="px-4 py-3">
        {cell("performance", r.performance ?? { state: "empty" }, () => {
          const p = r.performance?.state === "ok" ? r.performance.data : null;
          if (!p) return { main: "—" };
          const health = p.healthAlerts.find((h) => h.level === "attention");
          const main = p.monthlyRevenue === null ? "Health check only" : `${rupees(p.monthlyRevenue)} / 30 days`;
          const change = p.revenueChangePct === null ? "No earlier period yet" : `${p.revenueChangePct > 0 ? "▲ +" : p.revenueChangePct < 0 ? "▼ " : ""}${p.revenueChangePct}% on before`;
          return { main, sub: health ? "Account health needs attention" : change, tone: levelOf("performance") ? toneOf("performance") : "green" };
        })}
      </td>
      <td className="px-4 py-3">
        {cell("leakage", r.leakage, () => {
          const l = r.leakage.state === "ok" ? r.leakage.data : null;
          if (!l || l.monthlyLoss <= 0) return { main: "₹0 a month", sub: "No lost sales found", tone: "green" };
          return { main: `${rupees(l.monthlyLoss)} a month`, sub: l.topKind ? `${l.topKind.label}: ${plural(l.topKind.count, "SKU")}` : plural(l.issues, "issue"), tone: toneOf("leakage") };
        })}
      </td>
      <td className="px-4 py-3">
        {cell("stock", r.stock, () => {
          const s = r.stock.state === "ok" ? r.stock.data : null;
          if (!s) return { main: "—" };
          const urgent = s.outOfStock + s.runningOut;
          if (urgent) return { main: `${plural(urgent, "SKU")} at risk`, sub: `${s.outOfStock} out, ${s.runningOut} running out`, tone: "red" };
          if (s.reorder) return { main: `${plural(s.reorder, "SKU")} to reorder`, sub: `${plural(s.skuCount, "SKU")} tracked`, tone: "amber" };
          return { main: "No stock-outs", sub: `${plural(s.skuCount, "SKU")} tracked${s.otherAlerts ? `, ${plural(s.otherAlerts, "other alert")}` : ""}`, tone: toneOf("stock") };
        })}
      </td>
      <td className="px-4 py-3">
        {cell("ads", r.ads, () => {
          const a = r.ads.state === "ok" ? r.ads.data : null;
          if (!a || a.spend <= 0) return { main: "No spend", sub: "In the uploaded reports" };
          return {
            main: a.acosPct === null ? "No ad sales" : `ACoS ${a.acosPct}%`,
            sub: a.wastedSpend > 0 ? `${rupees(a.wastedSpend)} wasted of ${rupees(a.spend)}` : `${rupees(a.spend)} spend, target ${a.targetAcosPct}%`,
            tone: levelOf("ads") ? toneOf("ads") : "green",
          };
        })}
      </td>
      <td className="px-4 py-3">
        {cell("pricing", r.pricing, () => {
          const p = r.pricing.state === "ok" ? r.pricing.data : null;
          if (!p) return { main: "—" };
          const margin = p.averageMarginPct === null ? null : `Avg margin ${p.averageMarginPct}%`;
          if (p.lossMaking) return { main: `${plural(p.lossMaking, "SKU")} at a loss`, sub: margin ?? undefined, tone: "red" };
          if (p.belowTarget) return { main: `${plural(p.belowTarget, "SKU")} below target`, sub: margin ?? `Target ${p.targetMarginPct}%`, tone: "amber" };
          return { main: margin ?? "On target", sub: `${p.withCost} of ${plural(p.skuCount, "SKU")} costed`, tone: "green" };
        })}
      </td>
    </tr>
  );
}

export function BrandOverviewSkeleton() {
  return (
    <div className="mb-8 animate-pulse" aria-busy="true" aria-label="Loading brand health">
      <div className="mb-4 h-6 w-40 rounded-lg bg-line" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-36 rounded-2xl bg-line/70" />
        ))}
      </div>
      <div className="mt-6 h-64 rounded-2xl bg-line/60" />
    </div>
  );
}
