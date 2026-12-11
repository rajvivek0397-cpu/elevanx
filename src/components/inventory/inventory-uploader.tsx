"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { checkSheetFile, readGrid, SHEET_ACCEPT } from "@/components/intelligence/read-grid";
import { safeAction } from "@/components/ui/safe-action";
import { importSalesAction, importStockAction } from "@/lib/actions/inventory";
import { SALES_CHANNEL_LABELS, SALES_CHANNELS, STOCK_SOURCE_LABELS, STOCK_SOURCES, type SalesChannel, type StockSource } from "@/lib/domain/inventory";
import { guessFileKind, MAX_SALES_LINES, MAX_STOCK_LINES, readSalesSheet, readStockSheet, type SalesSheet, type StockSheet } from "@/lib/domain/inventory-sheet";
import { formatNumber } from "@/lib/domain/format";

const STOCK_TEMPLATE =
  "SKU,Product name,Location,Available,Inbound,Damaged,Received date,System qty,Counted qty,Unit cost,Lead time days,MOQ\n" +
  "YOUR-SKU-1,Your product,Main warehouse,120,0,2,2026-09-15,122,120,350,30,50\n";
const SALES_TEMPLATE = "Date,SKU,Channel,Units\n2026-12-01,YOUR-SKU-1,Amazon,4\n2026-12-01,YOUR-SKU-1,Flipkart,2\n2026-12-01,YOUR-SKU-1,Website,1\n";

const plural = (n: number, word: string) => `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;

type Parsed = { kind: "stock"; sheet: StockSheet } | { kind: "sales"; sheet: SalesSheet };

/** Upload a stock report or sales history for one brand. */
export function InventoryUploader({ brandId }: { brandId: string }) {
  const router = useRouter();
  const [file, setFile] = useState<{ name: string; grid: unknown[][] } | null>(null);
  const [kind, setKind] = useState<"stock" | "sales">("stock");
  const [source, setSource] = useState<StockSource>("warehouse");
  const [channel, setChannel] = useState<SalesChannel>("amazon");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const parsed = useMemo<Parsed | null>(
    () => (file ? (kind === "stock" ? { kind, sheet: readStockSheet(file.grid) } : { kind, sheet: readSalesSheet(file.grid, channel) }) : null),
    [file, kind, channel],
  );

  const onFile = async (f: File | undefined) => {
    setError(null);
    setNotice(null);
    setFile(null);
    if (!f) return;
    const bad = checkSheetFile(f, 15 * 1024 * 1024);
    if (bad) return setError(bad);
    try {
      const grid = await readGrid(f);
      const guess = guessFileKind(grid, f.name);
      setKind(guess.kind);
      setSource(guess.source);
      if (guess.channel) setChannel(guess.channel);
      setFile({ name: f.name.slice(0, 200), grid });
    } catch (err) {
      setError(`Couldn't read the file: ${err instanceof Error ? err.message : "unknown error"}.`);
    }
  };

  const tooBig = parsed ? (parsed.kind === "stock" ? parsed.sheet.lines.length > MAX_STOCK_LINES : parsed.sheet.lines.length > MAX_SALES_LINES) : false;

  const save = () =>
    start(async () => {
      if (!parsed || !file) return;
      setError(null);
      if (parsed.kind === "stock") {
        const res = await safeAction(() => importStockAction({ brand_id: brandId, source, file_name: file.name, as_of: parsed.sheet.asOf, lines: parsed.sheet.lines }));
        if (!res.ok) return setError(res.error);
        const r = res.data!;
        setNotice(`Saved ${plural(r.lines, "stock line")} for ${plural(r.skus, "SKU")} at ${STOCK_SOURCE_LABELS[source]}${r.replaced ? ", replacing the earlier report from there" : ""}.`);
      } else {
        const res = await safeAction(() =>
          importSalesAction({
            brand_id: brandId,
            channel: parsed.sheet.hasChannel ? "mixed" : channel,
            file_name: file.name,
            lines: parsed.sheet.lines.map((l) => [l.sku, l.channel, l.sold_on, l.units]),
          }),
        );
        if (!res.ok) return setError(res.error);
        const r = res.data!;
        setNotice(`Saved ${plural(r.units, "unit")} sold across ${plural(r.skus, "SKU")}, ${r.from} to ${r.to}. Days uploaded before for the same SKUs were replaced, so nothing is counted twice.`);
      }
      setFile(null);
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          aria-label="Stock report or sales history"
          accept={SHEET_ACCEPT}
          onChange={(e) => {
                // Clear the chooser so picking the same file again (after fixing it, or after an error) still uploads it.
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
          className="block text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-700 hover:file:bg-brand-100"
        />
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(STOCK_TEMPLATE)}`} download="elevanx-stock-template.csv" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Download className="size-4" aria-hidden /> Stock template
        </a>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(SALES_TEMPLATE)}`} download="elevanx-sales-template.csv" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Download className="size-4" aria-hidden /> Sales template
        </a>
      </div>
      <p className="text-xs text-muted">
        Stock: Amazon FBA inventory or inventory-age reports, Flipkart stock reports, or your own warehouse sheet (SKU and Available; Location, Inbound, Damaged, Received date, System qty,
        Counted qty, Unit cost, Lead time days and MOQ are optional). A new stock report replaces the last one from the same place. Sales: one row per order, day or week with Date, SKU and
        Units (Channel optional). Cancelled orders are left out.
      </p>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {parsed && file ? (
        <div className="space-y-4 rounded-xl border border-line bg-canvas/60 p-4 text-sm">
          <p className="font-semibold text-navy-900">{file.name}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="What's in this file?" htmlFor="inv-kind">
              <Select id="inv-kind" value={kind} onChange={(e) => setKind(e.target.value as "stock" | "sales")}>
                <option value="stock">Stock report (units on hand)</option>
                <option value="sales">Sales history (units sold)</option>
              </Select>
            </Field>
            {kind === "stock" ? (
              <Field label="Where is this stock?" htmlFor="inv-source">
                <Select id="inv-source" value={source} onChange={(e) => setSource(e.target.value as StockSource)}>
                  {STOCK_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {STOCK_SOURCE_LABELS[s]}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : (
              <Field label="Sold on" htmlFor="inv-channel" hint={parsed.kind === "sales" && parsed.sheet.hasChannel ? "Rows with a Channel use that; others use this." : undefined}>
                <Select id="inv-channel" value={channel} onChange={(e) => setChannel(e.target.value as SalesChannel)}>
                  {SALES_CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {SALES_CHANNEL_LABELS[c]}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
          </div>

          {parsed.kind === "stock" ? (
            <ul className="space-y-1">
              <li>
                {plural(parsed.sheet.lines.length, "stock line")}, {formatNumber(parsed.sheet.lines.reduce((a, l) => a + l.available, 0))} units available
              </li>
              {parsed.sheet.asOf ? <li>Report date: {parsed.sheet.asOf}</li> : <li className="text-muted">No report date in the file: today&apos;s date will be used.</li>}
              <li className="text-muted">
                Found: {[parsed.sheet.found.ages && "stock ages", parsed.sheet.found.receivedDates && "received dates", parsed.sheet.found.counts && "physical counts", parsed.sheet.found.costs && "unit costs"].filter(Boolean).join(", ") || "stock quantities only"}
              </li>
            </ul>
          ) : (
            <ul className="space-y-1">
              <li>
                {plural(parsed.sheet.lines.length, "day-and-SKU line")}, {formatNumber(parsed.sheet.lines.reduce((a, l) => a + l.units, 0))} units sold
                {parsed.sheet.periodStart ? `, ${parsed.sheet.periodStart} to ${parsed.sheet.periodEnd}` : ""}
              </li>
              {parsed.sheet.skipped.cancelled ? <li className="text-muted">{plural(parsed.sheet.skipped.cancelled, "cancelled order")} left out</li> : null}
              {parsed.sheet.skipped.old ? <li className="text-muted">{plural(parsed.sheet.skipped.old, "line")} older than 6 months left out (not needed for the forecast)</li> : null}
            </ul>
          )}

          {parsed.sheet.problems.length ? (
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
          {tooBig ? <Alert tone="error">This file has too many lines. Upload a shorter period, or weekly totals.</Alert> : null}

          <Button type="button" onClick={save} disabled={pending || tooBig || !parsed.sheet.lines.length}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />} Save to ElevanX
          </Button>
        </div>
      ) : null}
    </div>
  );
}
