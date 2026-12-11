import { Badge, type BadgeTone } from "@/components/ui/badge";
import { formatNumber } from "@/lib/domain/format";
import { MARKETPLACE_LABELS } from "@/lib/domain/marketplace-report";
import { LEAKAGE_KIND_LABELS, type LeakageKind, type MarketplaceLeakage } from "@/lib/validation/marketplace-leakage";

const rupees = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
const KIND_TONE: Record<LeakageKind, BadgeTone> = {
  not_buyable: "red",
  out_of_stock: "red",
  lost_buy_box: "orange",
  below_price_list: "amber",
  above_mrp: "red",
  not_listed: "neutral",
};

/** Sales leakage in rupees from uploaded Amazon and Flipkart reports. */
export function MarketplaceLeakageView({ leakage, limit = 25 }: { leakage: MarketplaceLeakage; limit?: number }) {
  const shown = leakage.items.slice(0, limit);
  const more = leakage.items.length - shown.length + leakage.items_omitted;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-red-50 px-4 py-3">
          <p className="text-xs font-medium text-red-800">Sales leaking per month</p>
          <p className="mt-0.5 font-display text-2xl font-extrabold text-red-700">{rupees(leakage.monthly_loss)}</p>
        </div>
        <div className="rounded-xl bg-canvas px-4 py-3">
          <p className="text-xs text-muted">From each SKU&apos;s own sales</p>
          <p className="mt-0.5 font-display text-lg font-bold text-navy-900">{rupees(leakage.monthly_loss_measured)}</p>
        </div>
        <div className="rounded-xl bg-canvas px-4 py-3">
          <p className="text-xs text-muted">Estimated (no sales of its own, or buy box)</p>
          <p className="mt-0.5 font-display text-lg font-bold text-navy-900">{rupees(leakage.monthly_loss_estimated)}</p>
        </div>
      </div>

      {leakage.by_kind.length ? (
        <ul className="flex flex-wrap gap-2 text-xs">
          {leakage.by_kind.map((k) => (
            <li key={k.kind} className="rounded-full border border-line bg-white px-3 py-1.5 text-navy-800">
              <span className="font-semibold">{LEAKAGE_KIND_LABELS[k.kind]}</span>: {formatNumber(k.count)}
              {k.monthly_loss > 0 ? ` · ${rupees(k.monthly_loss)}/month` : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No leakage found in the uploaded reports.</p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {leakage.marketplaces.map((m) => (
          <div key={m.marketplace} className="rounded-xl border border-line px-4 py-3 text-sm">
            <p className="font-semibold text-navy-900">{MARKETPLACE_LABELS[m.marketplace]}</p>
            <p className="mt-1 text-muted">
              {m.listings_file
                ? `${formatNumber(m.listings)} listings: ${formatNumber(m.active)} active, ${formatNumber(m.out_of_stock)} out of stock, ${formatNumber(m.not_buyable)} suppressed or inactive.`
                : "No listings report."}{" "}
              {m.sales_file && m.monthly_revenue !== null
                ? `Selling about ${rupees(m.monthly_revenue)} a month (${m.sales_from} to ${m.sales_to}).`
                : "No sales report."}
            </p>
          </div>
        ))}
      </div>

      {shown.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Problem</th>
                <th scope="col" className="px-3 py-2 font-medium">SKU</th>
                <th scope="col" className="px-3 py-2 font-medium">What we found</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Per month</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((i, idx) => (
                <tr key={`${i.kind}-${i.marketplace}-${i.sku}-${idx}`} className="break-inside-avoid align-top">
                  <td className="px-3 py-2.5">
                    <Badge tone={KIND_TONE[i.kind]}>{LEAKAGE_KIND_LABELS[i.kind]}</Badge>
                    <span className="mt-1 block text-xs text-muted">{MARKETPLACE_LABELS[i.marketplace]}</span>
                  </td>
                  <td className="max-w-[200px] px-3 py-2.5">
                    <span className="font-medium text-navy-900">{i.sku}</span>
                    {i.title ? <span className="block truncate text-xs text-muted">{i.title}</span> : null}
                  </td>
                  <td className="px-3 py-2.5 text-navy-800">{i.detail}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                    {i.monthly_loss === null ? <span className="text-muted">—</span> : <span className="font-semibold text-navy-900">{rupees(i.monthly_loss)}</span>}
                    {i.estimated ? <span className="block text-xs text-muted">estimate</span> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {more > 0 ? <p className="px-3 pt-2 text-xs text-muted">and {formatNumber(more)} smaller items.</p> : null}
        </div>
      ) : null}

      {leakage.notes.length ? (
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted">
          {leakage.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
