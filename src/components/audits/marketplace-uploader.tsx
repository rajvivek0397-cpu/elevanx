"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { checkSheetFile, readGrid, SHEET_ACCEPT } from "@/components/intelligence/read-grid";
import { safeAction } from "@/components/ui/safe-action";
import { importListingsAction, importSalesReportAction } from "@/lib/actions/marketplace-reports";
import { importReturnsReportAction } from "@/lib/actions/returns";
import { MAX_RETURN_LINES, readOrderLines, readReturnsSheet, REASON_LABELS, type ReturnsSheet } from "@/lib/domain/returns";
import {
  guessReport,
  LISTING_STATUS_LABELS,
  LISTING_STATUSES,
  MARKETPLACE_LABELS,
  MARKETPLACES,
  MAX_LISTING_LINES,
  MAX_SALES_REPORT_LINES,
  periodDays,
  readListingsSheet,
  readSalesReportSheet,
  REPORT_KIND_LABELS,
  REPORT_KINDS,
  type ListingsSheet,
  type Marketplace,
  type ReportKind,
  type SalesReportSheet,
} from "@/lib/domain/marketplace-report";
import { formatNumber } from "@/lib/domain/format";

const LISTINGS_TEMPLATE = "SKU,ASIN or FSN,Title,Price,MRP,Quantity,Status,Reason\nYOUR-SKU-1,B0XXXXXXX1,Your product,899,1299,40,Active,\nYOUR-SKU-2,B0XXXXXXX2,Your other product,649,999,0,Suppressed,Missing main image\n";
const SALES_TEMPLATE = "SKU,ASIN or FSN,Title,Units,Sales,Sessions,Buy box %\nYOUR-SKU-1,B0XXXXXXX1,Your product,120,107880,3400,96\n";
const RETURNS_TEMPLATE =
  "Order ID,SKU,Return Type,Return Reason,Quantity,Order Amount,Return Status,Return Date,Courier,Pincode,Payment Method\nAMZ12345,BOT1001,Customer return,Item arrived damaged,1,649,Received,2026-11-20,Delhivery,302001,Prepaid\nAMZ12346,BOT1001,RTO,Customer refused COD,1,649,Received,2026-11-22,Delhivery,110001,COD\n";

const plural = (n: number, word: string) => `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

type Parsed = { kind: "listings"; sheet: ListingsSheet } | { kind: "sales"; sheet: SalesReportSheet } | { kind: "returns"; sheet: ReturnsSheet };

/** Upload an Amazon or Flipkart listings or sales report for one brand. */
export function MarketplaceUploader({ brandId }: { brandId: string }) {
  const router = useRouter();
  const [file, setFile] = useState<{ name: string; grid: unknown[][] } | null>(null);
  const [kind, setKind] = useState<ReportKind>("listings");
  const [marketplace, setMarketplace] = useState<Marketplace>("amazon");
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(today());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const parsed = useMemo<Parsed | null>(
    () =>
      !file
        ? null
        : kind === "listings"
          ? { kind, sheet: readListingsSheet(file.grid) }
          : kind === "sales"
            ? { kind, sheet: readSalesReportSheet(file.grid) }
            : { kind, sheet: readReturnsSheet(file.grid, marketplace) },
    [file, kind, marketplace],
  );
  // Order-level lines (order ID, payment method, pincode, courier) also feed the Returns & RTO agent.
  const orders = useMemo(() => (file && kind === "sales" ? readOrderLines(file.grid, marketplace) : null), [file, kind, marketplace]);
  const fileDates = (parsed?.kind === "sales" || parsed?.kind === "returns") && parsed.sheet.periodStart ? { from: parsed.sheet.periodStart, to: parsed.sheet.periodEnd! } : null;
  const period = fileDates ?? { from, to };
  const periodOk = /^\d{4}-\d{2}-\d{2}$/.test(period.from) && /^\d{4}-\d{2}-\d{2}$/.test(period.to) && period.from <= period.to;

  const onFile = async (f: File | undefined) => {
    setError(null);
    setNotice(null);
    setFile(null);
    if (!f) return;
    const bad = checkSheetFile(f, 25 * 1024 * 1024);
    if (bad) return setError(bad);
    try {
      // Excel downloads can hold several sheets (instructions, data, lookups): use the one with the most report lines.
      const grid = await readGrid(f, (g) => Math.max(readListingsSheet(g).lines.length, readSalesReportSheet(g).lines.length, readReturnsSheet(g, "amazon").lines.length));
      const guess = guessReport(grid, f.name);
      setKind(guess.kind);
      setMarketplace(guess.marketplace);
      setFile({ name: f.name.slice(0, 200), grid });
    } catch (err) {
      setError(`Couldn't read the file: ${err instanceof Error ? err.message : "unknown error"}.`);
    }
  };

  const tooBig = parsed ? parsed.sheet.lines.length > (parsed.kind === "listings" ? MAX_LISTING_LINES : parsed.kind === "sales" ? MAX_SALES_REPORT_LINES : MAX_RETURN_LINES) : false;

  const save = () =>
    start(async () => {
      if (!parsed || !file) return;
      setError(null);
      const base = { brand_id: brandId, marketplace, file_name: file.name };
      if (parsed.kind === "returns") {
        const res = await safeAction(() => importReturnsReportAction({ ...base, period_start: period.from, period_end: period.to, lines: parsed.sheet.lines }));
        if (!res.ok) return setError(res.error);
        const r = res.data!;
        setNotice(
          `Saved ${plural(r.lines, "return line")} from the ${MARKETPLACE_LABELS[marketplace]} returns report: ${plural(r.customerReturns, "unit")} returned by customers and ${plural(r.rto, "unit")} RTO${
            r.replaced ? `, replacing ${r.replaced === 1 ? "an earlier report" : `${r.replaced} earlier reports`} for the same dates` : ""
          }. See them under Returns & RTO.`,
        );
        setFile(null);
        router.refresh();
        return;
      }
      const res =
        parsed.kind === "listings"
          ? await safeAction(() => importListingsAction({ ...base, lines: parsed.sheet.lines }))
          : await safeAction(() =>
              importSalesReportAction({
                ...base,
                period_start: period.from,
                period_end: period.to,
                lines: parsed.sheet.lines,
                daily: fileDates ? parsed.sheet.daily : [],
                orders: fileDates && orders ? orders.lines : [],
              }),
            );
      if (!res.ok) return setError(res.error);
      const r = res.data!;
      setNotice(
        `Saved ${plural(r.lines, parsed.kind === "listings" ? "listing" : "SKU")} from the ${MARKETPLACE_LABELS[marketplace]} ${parsed.kind === "listings" ? "listings" : "sales"} report${
          r.replaced ? (parsed.kind === "listings" ? ", replacing the earlier one" : `, replacing ${r.replaced === 1 ? "an earlier report" : `${r.replaced} earlier reports`} for the same dates`) : ""
        }.${parsed.kind === "sales" ? " It is also used by Marketplace performance." : ""}${r.orders ? ` ${plural(r.orders.orders, "order")} saved for Returns & RTO.` : ""}`,
      );
      setFile(null);
      router.refresh();
    });

  const statusCounts =
    parsed?.kind === "listings" ? LISTING_STATUSES.map((s) => [s, parsed.sheet.lines.filter((l) => l.status === s).length] as const).filter(([, n]) => n > 0) : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          aria-label="Amazon or Flipkart report"
          accept={SHEET_ACCEPT}
          onChange={(e) => {
                // Clear the chooser so picking the same file again (after fixing it, or after an error) still uploads it.
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
          className="block text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-700 hover:file:bg-brand-100"
        />
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(LISTINGS_TEMPLATE)}`} download="elevanx-listings-template.csv" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Download className="size-4" aria-hidden /> Listings template
        </a>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(SALES_TEMPLATE)}`} download="elevanx-marketplace-sales-template.csv" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Download className="size-4" aria-hidden /> Sales template
        </a>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(RETURNS_TEMPLATE)}`} download="elevanx-returns-template.csv" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Download className="size-4" aria-hidden /> Returns template
        </a>
      </div>
      <p className="text-xs text-muted">
        Listings: Amazon All Listings or Active Listings report, Amazon suppressed listings, or the Flipkart listings export (SKU or ASIN/FSN; Price, MRP, Quantity, Status and
        Reason are used when present). Sales: Amazon Business Report &ldquo;Detail Page Sales and Traffic by Child Item&rdquo;, or a Flipkart sales or orders report (SKU and Units;
        Sales, Sessions and Buy box % when present), or the Amazon orders report. Cancelled and returned orders are left out of sales, and counted separately for
        Marketplace performance. Orders reports with order IDs also fill Returns &amp; RTO (payment method, pincode and courier are used when present). Returns:
        the Amazon returns report (Reports → Return reports, or FBA customer returns) or the Flipkart returns report, which also lists RTO as &ldquo;courier return&rdquo;. A new listings report replaces the last one. Sales reports are kept month after month, so the performance agent can show trends: a new one
        only replaces an older one that covers the same dates.
      </p>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {parsed && file ? (
        <div className="space-y-4 rounded-xl border border-line bg-canvas/60 p-4 text-sm">
          <p className="font-semibold text-navy-900">{file.name}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Marketplace" htmlFor="mp-marketplace">
              <Select id="mp-marketplace" value={marketplace} onChange={(e) => setMarketplace(e.target.value as Marketplace)}>
                {MARKETPLACES.map((m) => (
                  <option key={m} value={m}>
                    {MARKETPLACE_LABELS[m]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="What's in this file?" htmlFor="mp-kind">
              <Select id="mp-kind" value={kind} onChange={(e) => setKind(e.target.value as ReportKind)}>
                {REPORT_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {REPORT_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {parsed.kind === "sales" || parsed.kind === "returns" ? (
            fileDates ? (
              <p>
                {parsed.kind === "returns" ? "Return dates" : "Order dates"} in the file: {fileDates.from} to {fileDates.to} ({plural(periodDays(fileDates.from, fileDates.to), "day")})
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Report covers from" htmlFor="mp-from" hint="The first day you picked when downloading the report.">
                  <Input id="mp-from" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
                </Field>
                <Field label="Report covers to" htmlFor="mp-to" hint={periodOk ? `${plural(periodDays(from, to), "day")}` : "Pick the last day of the report."}>
                  <Input id="mp-to" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
                </Field>
              </div>
            )
          ) : null}

          {parsed.kind === "returns" ? (
            <ul className="space-y-1">
              <li>
                {plural(parsed.sheet.lines.length, "return line")}: {plural(parsed.sheet.lines.filter((l) => l.return_type === "customer_return").reduce((n, l) => n + l.quantity, 0), "unit")} returned by
                customers, {plural(parsed.sheet.lines.filter((l) => l.return_type === "rto").reduce((n, l) => n + l.quantity, 0), "unit")} RTO (never delivered)
              </li>
              {parsed.sheet.lines.length ? (
                <li className="text-muted">
                  Top reasons:{" "}
                  {Object.entries(
                    parsed.sheet.lines.reduce<Record<string, number>>((acc, l) => ({ ...acc, [l.reason_category]: (acc[l.reason_category] ?? 0) + l.quantity }), {}),
                  )
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 4)
                    .map(([c, q]) => `${REASON_LABELS[c as keyof typeof REASON_LABELS]} ${q}`)
                    .join(" · ")}
                </li>
              ) : null}
              <li className="text-muted">
                Found: order IDs, SKUs
                {[parsed.sheet.found.type && "return type", parsed.sheet.found.reason && "reasons", parsed.sheet.found.value && "amounts", parsed.sheet.found.courier && "courier", parsed.sheet.found.pincode && "pincode"]
                  .filter(Boolean)
                  .map((t) => `, ${t}`)
                  .join("")}
                {!parsed.sheet.found.type ? ". No return type column: lines are counted as RTO only when the status or reason says so." : ""}
              </li>
            </ul>
          ) : parsed.kind === "listings" ? (
            <ul className="space-y-1">
              <li>{plural(parsed.sheet.lines.length, "listing")}</li>
              {statusCounts.length ? <li>{statusCounts.map(([s, n]) => `${LISTING_STATUS_LABELS[s]}: ${formatNumber(n)}`).join(" · ")}</li> : null}
              <li className="text-muted">
                Found: {[parsed.sheet.found.prices && "prices", parsed.sheet.found.mrp && "MRP", parsed.sheet.found.quantity && "quantities", parsed.sheet.found.status && "listing status"].filter(Boolean).join(", ") || "SKUs only"}
                {!parsed.sheet.found.status ? ". No status column: listings are treated as active unless the quantity is 0." : ""}
              </li>
            </ul>
          ) : (
            <ul className="space-y-1">
              <li>
                {plural(parsed.sheet.lines.length, "SKU")}, {plural(parsed.sheet.lines.reduce((a, l) => a + l.units, 0), "unit")} sold
                {parsed.sheet.found.revenue ? `, ₹${Math.round(parsed.sheet.lines.reduce((a, l) => a + (l.revenue ?? 0), 0)).toLocaleString("en-IN")} in sales` : ""}
              </li>
              {parsed.sheet.skipped.cancelled || parsed.sheet.skipped.returned ? (
                <li className="text-muted">
                  {[parsed.sheet.skipped.cancelled && plural(parsed.sheet.skipped.cancelled, "cancelled order"), parsed.sheet.skipped.returned && plural(parsed.sheet.skipped.returned, "returned order")]
                    .filter(Boolean)
                    .join(" and ")}{" "}
                  left out of sales
                </li>
              ) : null}
              {fileDates && parsed.sheet.daily.length ? (
                <li className="text-muted">
                  Has order dates: Marketplace performance will show weekly sales{parsed.sheet.found.revenue ? "" : " (units only, no rupee column found)"}, cancellations and returns
                  {parsed.sheet.dailyByWeek ? " (a big file, so it is added up by week)" : ""}.
                </li>
              ) : null}
              {fileDates && orders?.lines.length ? (
                <li className="text-muted">
                  {plural(new Set(orders.lines.map((o) => o.marketplace_order_id)).size, "order")} with order IDs for Returns &amp; RTO
                  {[orders.found.payment && "payment method", orders.found.pincode && "pincode", orders.found.courier && "courier"].filter(Boolean).length
                    ? ` (with ${[orders.found.payment && "payment method", orders.found.pincode && "pincode", orders.found.courier && "courier"].filter(Boolean).join(", ")})`
                    : " (no payment method, pincode or courier columns)"}
                  .
                </li>
              ) : null}
              <li className="text-muted">
                Found: {["units", parsed.sheet.found.revenue && "sales in rupees", parsed.sheet.found.sessions && "sessions", parsed.sheet.found.buyBox && "buy box %"].filter(Boolean).join(", ")}
              </li>
            </ul>
          )}

          {parsed.sheet.lines.length > 0 && parsed.sheet.problems.length > 0 ? (
            <div className="text-amber-800">
              <p className="font-medium">{plural(parsed.sheet.problems.length, "row")} skipped:</p>
              <ul className="list-disc pl-5 text-xs">
                {parsed.sheet.problems.slice(0, 8).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {parsed.sheet.problems.length > 8 ? <li>and {parsed.sheet.problems.length - 8} more</li> : null}
              </ul>
            </div>
          ) : null}
          {!parsed.sheet.lines.length ? (
            <Alert tone="error">
              Nothing in this file can be saved as {parsed.kind === "listings" ? "a listings report" : parsed.kind === "sales" ? "a sales report" : "a returns report"}.{" "}
              {parsed.sheet.problems[0] ?? ""} First check &ldquo;What&apos;s in this file?&rdquo; above: if it is another kind of report, change it there. Otherwise open the file and
              check that one of the first 10 rows holds the column names (for example SKU, ASIN or FSN
              {parsed.kind === "sales" ? ", and Units or Quantity" : parsed.kind === "returns" ? ", and Order ID" : ""}).
            </Alert>
          ) : null}
          {tooBig ? <Alert tone="error">This file has too many lines. Download a smaller report.</Alert> : null}

          <Button type="button" onClick={save} disabled={pending || tooBig || !parsed.sheet.lines.length || (parsed.kind !== "listings" && !periodOk)}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />} Save to ElevanX
          </Button>
        </div>
      ) : null}
    </div>
  );
}
