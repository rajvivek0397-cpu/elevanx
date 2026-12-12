import { Info } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { formatDate, formatNumber } from "@/lib/domain/format";
import {
  HIGH_CUSTOMER_RETURN_PCT,
  HIGH_RTO_PCT,
  LOSS_ASSUMPTIONS,
  REASON_LABELS,
  RETURN_TYPE_LABELS,
  SKU_FLAG_LABELS,
  type ReturnsAnalysis,
  type ReturnsRow,
} from "@/lib/domain/returns";
import type { ReturnsReport } from "@/lib/ai/returns";

// Shared by the agency page (/returns/[brandId]) and the client portal, so
// both show the same numbers worked out by the same code.

export const rupees = (v: number | null) => (v === null ? "—" : `₹${Math.round(v).toLocaleString("en-IN")}`);
export const pct = (v: number | null) => (v === null ? "—" : `${v}%`);

const th = "px-3 py-3 font-medium";
const thr = `${th} text-right`;
const td = "px-3 py-2.5 text-right tabular-nums";

function Rate({ value, high }: { value: number | null; high: number }) {
  if (value === null) return <span className="text-muted">—</span>;
  return <span className={value >= high ? "font-semibold text-red-700" : ""}>{value}%</span>;
}

function RowsTable({ rows, first, extra }: { rows: ReturnsRow[]; first: string; extra?: (r: ReturnsRow) => string | null }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
          <tr>
            <th scope="col" className={th}>{first}</th>
            <th scope="col" className={thr}>Shipped</th>
            <th scope="col" className={thr}>Customer returns</th>
            <th scope="col" className={thr}>RTO</th>
            <th scope="col" className={thr}>Money lost</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.key} className="align-top">
              <td className="px-3 py-2.5">
                <span className="font-medium text-navy-900">{r.label}</span>
                {extra?.(r) ? <span className="block text-xs text-muted">{extra(r)}</span> : null}
                {r.lowVolume && r.shipped > 0 ? <span className="block text-xs text-muted">few orders</span> : null}
              </td>
              <td className={td}>{formatNumber(r.shipped)}</td>
              <td className={td}>
                <Rate value={r.customerReturnRatePct} high={HIGH_CUSTOMER_RETURN_PCT} />
                <span className="block text-xs text-muted">{formatNumber(r.customerReturns)} units</span>
              </td>
              <td className={td}>
                <Rate value={r.rtoRatePct} high={HIGH_RTO_PCT} />
                <span className="block text-xs text-muted">{formatNumber(r.rto)} units</span>
              </td>
              <td className={td}>{rupees(r.moneyLost)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function returnsHeroStats(a: ReturnsAnalysis) {
  const t = a.totals;
  return [
    { label: "Customer return rate", value: pct(t.customerReturnRatePct) },
    { label: "RTO rate", value: pct(t.rtoRatePct) },
    { label: "Money lost (est.)", value: rupees(t.moneyLost) },
    { label: "Sales returned", value: rupees(t.valueReturned) },
  ];
}

/** Everything worked out by code: rates by marketplace, payment, SKU, reason, pincode and courier. */
export function ReturnsTables({ analysis: a, audience }: { analysis: ReturnsAnalysis; audience: "agency" | "client" }) {
  const t = a.totals;
  const cr = a.reasons.filter((r) => r.type === "customer_return");
  const rto = a.reasons.filter((r) => r.type === "rto");
  return (
    <>
      <Card className="mb-6">
        <CardHeader
          title="Customer returns and RTO, side by side"
          description={`${a.period.from ? `Orders from ${formatDate(a.period.from)} to ${formatDate(a.period.to!)}. ` : ""}A customer return was delivered and sent back. RTO (return to origin) was never delivered and came back to the seller.`}
        />
        <CardBody>
          <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-line p-4">
              <dt className="text-muted">Units shipped</dt>
              <dd className="font-display text-2xl font-bold text-navy-900">{formatNumber(t.shipped)}</dd>
              <dd className="text-xs text-muted">
                {formatNumber(t.orders)} orders{t.cancelledUnits ? ` · ${formatNumber(t.cancelledUnits)} units cancelled before dispatch` : ""}
              </dd>
            </div>
            <div className="rounded-xl border border-line p-4">
              <dt className="text-muted">Customer returns</dt>
              <dd className="font-display text-2xl font-bold text-navy-900">{formatNumber(t.customerReturns)} units</dd>
              <dd className="text-xs text-muted">{pct(t.customerReturnRatePct)} of shipped units</dd>
            </div>
            <div className="rounded-xl border border-line p-4">
              <dt className="text-muted">RTO</dt>
              <dd className="font-display text-2xl font-bold text-navy-900">{formatNumber(t.rto)} units</dd>
              <dd className="text-xs text-muted">{pct(t.rtoRatePct)} of shipped units</dd>
            </div>
            <div className="rounded-xl border border-line p-4">
              <dt className="text-muted">Money lost (estimate)</dt>
              <dd className="font-display text-2xl font-bold text-red-700">{rupees(t.moneyLost)}</dd>
              <dd className="text-xs text-muted">
                {rupees(t.shippingCost)} shipping both ways{t.writeOff ? ` + ${rupees(t.writeOff)} damaged or defective stock` : ""}
              </dd>
            </div>
          </dl>
          {t.openReturns ? (
            <p className="mt-4 text-sm text-muted">
              {formatNumber(t.openReturns)} returned units ({rupees(t.openValue)}) are still requested or on their way back: check they arrive and are counted.
            </p>
          ) : null}
          <details className="mt-4 text-xs text-muted">
            <summary className="cursor-pointer font-medium text-brand-600">How money lost is worked out</summary>
            <p className="mt-2">
              Estimated shipping of ₹{LOSS_ASSUMPTIONS.rtoShippingPerUnit} per RTO unit (forward and return) and ₹{LOSS_ASSUMPTIONS.customerReturnShippingPerUnit} per customer return
              (forward and reverse pick-up), plus the full sale value of customer returns marked damaged or defective, because they usually can&apos;t be sold as new. Sales returned is
              the sale value of every returned unit: that money was refunded or never collected. Rates only count returns whose order is in the uploaded orders reports.
            </p>
          </details>
        </CardBody>
      </Card>

      {a.notes.length && audience === "agency" ? (
        <Alert tone="info" className="mb-6">
          <span className="inline-flex items-center gap-1 font-semibold">
            <Info className="size-4" aria-hidden /> To get more out of this page
          </span>
          <ul className="mt-1 list-disc pl-5">
            {a.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="By marketplace" />
          <RowsTable rows={a.byMarketplace} first="Marketplace" extra={(r) => {
            const m = a.byMarketplace.find((x) => x.key === r.key)!;
            return [!m.hasOrders && "no orders report", !m.hasReturnsReport && "no returns report"].filter(Boolean).join(" · ") || null;
          }} />
        </Card>
        <Card>
          <CardHeader title="Cash on delivery vs prepaid" description="RTO is usually much higher on COD orders, which customers can refuse at the door." />
          {a.byPayment.length ? <RowsTable rows={a.byPayment} first="Payment" /> : <CardBody className="text-sm text-muted">No orders yet.</CardBody>}
        </Card>
      </div>

      <Card className="mb-6">
        <CardHeader
          title="SKUs"
          description={`Most money lost first. ${a.counts.highReturns} with customer returns of ${HIGH_CUSTOMER_RETURN_PCT}% or more, ${a.counts.highRto} with RTO of ${HIGH_RTO_PCT}% or more (SKUs with at least 20 units shipped).`}
        />
        {a.bySku.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className={th}>SKU</th>
                  <th scope="col" className={thr}>Shipped</th>
                  <th scope="col" className={thr}>Customer returns</th>
                  <th scope="col" className={thr}>RTO</th>
                  <th scope="col" className={thr}>Money lost</th>
                  <th scope="col" className={th}>Main reason</th>
                  <th scope="col" className={th}>Watch out</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {a.bySku.slice(0, 60).map((s) => (
                  <tr key={s.key} className="align-top">
                    <td className="max-w-[240px] px-3 py-2.5">
                      <span className="font-medium text-navy-900">{s.key}</span>
                      {s.name ? <span className="block truncate text-xs text-muted" title={s.name}>{s.name}</span> : null}
                    </td>
                    <td className={td}>{formatNumber(s.shipped)}</td>
                    <td className={td}>
                      <Rate value={s.customerReturnRatePct} high={HIGH_CUSTOMER_RETURN_PCT} />
                      <span className="block text-xs text-muted">{formatNumber(s.customerReturns)} units</span>
                    </td>
                    <td className={td}>
                      <Rate value={s.rtoRatePct} high={HIGH_RTO_PCT} />
                      <span className="block text-xs text-muted">{formatNumber(s.rto)} units</span>
                    </td>
                    <td className={td}>{rupees(s.moneyLost)}</td>
                    <td className="px-3 py-2.5 text-xs">{s.topReason ? REASON_LABELS[s.topReason] : "—"}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {s.flags.map((f) => (
                          <Badge key={f} tone={f === "high_returns" || f === "high_rto" ? "red" : "amber"}>
                            {SKU_FLAG_LABELS[f]}
                          </Badge>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {a.bySku.length > 60 ? <p className="border-t border-line px-6 py-3 text-xs text-muted">and {a.bySku.length - 60} more.</p> : null}
          </div>
        ) : (
          <CardBody className="text-sm text-muted">No orders or returns yet.</CardBody>
        )}
      </Card>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        {[
          { title: "Why customers return", rows: cr, empty: "No customer returns with reasons yet." },
          { title: "Why orders come back undelivered (RTO)", rows: rto, empty: "No RTO with reasons yet." },
        ].map((block) => (
          <Card key={block.title}>
            <CardHeader title={block.title} description="Share of all returned units." />
            {block.rows.length ? (
              <ul className="divide-y divide-line px-6 pb-4 text-sm">
                {block.rows.map((r) => (
                  <li key={`${r.type}-${r.category}`} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      {REASON_LABELS[r.category]} <span className="text-xs text-muted">· {RETURN_TYPE_LABELS[r.type]}</span>
                    </span>
                    <span className="tabular-nums text-navy-900">
                      {formatNumber(r.units)} units · {r.sharePct}% · {rupees(r.value)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <CardBody className="text-sm text-muted">{block.empty}</CardBody>
            )}
          </Card>
        ))}
      </div>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Pincodes with the most returns" description="From the delivery pincode in the orders or returns reports." />
          {a.byPincode.length ? (
            <RowsTable rows={a.byPincode.slice(0, 15)} first="Pincode" extra={(r) => a.byPincode.find((p) => p.key === r.key)?.city ?? null} />
          ) : (
            <CardBody className="text-sm text-muted">No pincodes in the reports yet.</CardBody>
          )}
        </Card>
        <Card>
          <CardHeader title="By courier" description="From the courier or carrier column in the orders or returns reports." />
          {a.byCourier.length ? <RowsTable rows={a.byCourier} first="Courier" /> : <CardBody className="text-sm text-muted">No courier names in the reports yet.</CardBody>}
        </Card>
      </div>
    </>
  );
}

const ACTION_LABELS: Record<ReturnsReport["actions"][number]["action"], string> = {
  fix_listing: "Fix the listing",
  improve_packaging: "Better packaging",
  quality_check: "Quality check",
  fix_picking: "Fix picking and packing",
  update_size_guide: "Size guide",
  verify_cod_orders: "Verify COD orders",
  limit_cod: "Limit COD",
  push_prepaid: "Push prepaid",
  block_pincode: "Limit a pincode",
  change_courier: "Change courier",
  fix_address_capture: "Fix addresses",
  claim_reimbursement: "Claim reimbursement",
  investigate: "Look into it",
  add_data: "Add data",
};
const URGENCY: Record<ReturnsReport["actions"][number]["urgency"], string> = { today: "Today", this_week: "This week", this_month: "This month" };
const PROBLEM: Record<ReturnsReport["actions"][number]["problem"], string> = { customer_return: "Customer returns", rto: "RTO", both: "Returns and RTO" };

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

/** Claude's recommendations. */
export function ReturnsReportView({ report, model }: { report: ReturnsReport; model?: string | null }) {
  return (
    <div className="space-y-6">
      <p className="font-display text-lg font-bold text-navy-900">{report.headline}</p>
      <List title="Key findings" items={report.summary} />
      <div className="grid gap-6 md:grid-cols-2">
        <List title="Customer returns" items={report.customer_returns} />
        <List title="RTO" items={report.rto} />
      </div>
      {report.actions.length ? (
        <div>
          <h3 className="text-sm font-semibold text-navy-900">What to do</h3>
          <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
            {report.actions.map((a, i) => (
              <li key={`${a.target}-${i}`} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                <Badge tone={a.urgency === "today" ? "red" : a.urgency === "this_week" ? "amber" : "neutral"}>{URGENCY[a.urgency]}</Badge>
                <div className="min-w-0 flex-1">
                  <span className="font-medium text-navy-900">{a.target}</span>{" "}
                  <span className="text-xs text-muted">
                    · {ACTION_LABELS[a.action]} · {PROBLEM[a.problem]}
                  </span>
                  <p className="text-navy-800">{a.note}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="grid gap-6 md:grid-cols-2">
        <List title="Risks" items={report.risks} />
        <List title="Missing data" items={report.data_gaps} />
      </div>
      {model !== undefined ? <p className="text-xs text-muted">Written by {model ?? "Claude"}. Check the numbers in the tables before acting.</p> : null}
    </div>
  );
}
