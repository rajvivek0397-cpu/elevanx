"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { checkSheetFile, readGrid, SHEET_ACCEPT } from "@/components/intelligence/read-grid";
import { safeAction } from "@/components/ui/safe-action";
import { importAdsAction } from "@/lib/actions/ads";
import { ADS_MARKETPLACE_LABELS, ADS_MARKETPLACES, ADS_REPORT_TYPE_LABELS, ADS_REPORT_TYPES, type AdsMarketplace, type AdsReportType } from "@/lib/domain/ads";
import { guessAdsFile, MAX_AD_LINES, readAdsSheet } from "@/lib/domain/ads-sheet";
import { toAdLineTuple } from "@/lib/validation/ads";
import { formatNumber } from "@/lib/domain/format";
import { rs } from "@/components/pricing/format";

const SEARCH_TERM_TEMPLATE =
  "Start Date,End Date,Campaign Name,Ad Group Name,Targeting,Match Type,Customer Search Term,Impressions,Clicks,Spend,7 Day Total Sales,7 Day Total Orders (#)\n" +
  "2026-11-01,2026-11-30,YOUR CAMPAIGN,YOUR AD GROUP,your keyword,BROAD,what a shopper typed,1200,30,450.50,1800,3\n";
const TOTAL_SALES_TEMPLATE = "SKU,Title,Units Ordered,Ordered Product Sales\nYOUR-SKU-1,Your product,40,32000\n";

const plural = (n: number, word: string) => `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;

/** Upload an Amazon or Flipkart ad report (or a total sales file) for one brand. */
export function AdsUploader({ brandId }: { brandId: string }) {
  const router = useRouter();
  const [file, setFile] = useState<{ name: string; grid: unknown[][] } | null>(null);
  const [marketplace, setMarketplace] = useState<AdsMarketplace>("amazon");
  const [reportType, setReportType] = useState<AdsReportType>("search_term");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const sheet = useMemo(() => (file ? readAdsSheet(file.grid, marketplace, reportType) : null), [file, marketplace, reportType]);
  const totals = useMemo(() => (sheet ? sheet.lines.reduce((a, l) => ({ spend: a.spend + l.spend, sales: a.sales + l.sales, orders: a.orders + l.orders }), { spend: 0, sales: 0, orders: 0 }) : null), [sheet]);

  const onFile = async (f: File | undefined) => {
    setError(null);
    setNotice(null);
    setFile(null);
    if (!f) return;
    const bad = checkSheetFile(f, 15 * 1024 * 1024);
    if (bad) return setError(bad);
    try {
      const grid = await readGrid(f);
      const guess = guessAdsFile(grid, f.name);
      setMarketplace(guess.marketplace);
      setReportType(guess.reportType);
      setFile({ name: f.name.slice(0, 200), grid });
    } catch (err) {
      setError(`Couldn't read the file: ${err instanceof Error ? err.message : "unknown error"}.`);
    }
  };

  const tooBig = sheet ? sheet.lines.length > MAX_AD_LINES : false;

  const save = () =>
    start(async () => {
      if (!sheet || !file) return;
      setError(null);
      const res = await safeAction(() =>
        importAdsAction({
          brand_id: brandId,
          marketplace,
          report_type: reportType,
          file_name: file.name,
          period_start: sheet.periodStart,
          period_end: sheet.periodEnd,
          lines: sheet.lines.map(toAdLineTuple),
        }),
      );
      if (!res.ok) return setError(res.error);
      const r = res.data!;
      setNotice(
        reportType === "total_sales"
          ? `Saved total sales of ${rs(r.sales)} across ${plural(r.lines, "SKU")} for ${ADS_MARKETPLACE_LABELS[marketplace].replace(" Ads", "")}${r.replaced ? ", replacing the earlier file" : ""}.`
          : `Saved ${plural(r.lines, "line")} with ${rs(r.spend)} of ad spend${r.replaced ? `, replacing the earlier ${ADS_REPORT_TYPE_LABELS[reportType].toLowerCase()}` : ""}.`,
      );
      setFile(null);
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          aria-label="Ad report or total sales file"
          accept={SHEET_ACCEPT}
          onChange={(e) => {
                // Clear the chooser so picking the same file again (after fixing it, or after an error) still uploads it.
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
          className="block text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-700 hover:file:bg-brand-100"
        />
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(SEARCH_TERM_TEMPLATE)}`} download="elevanx-search-term-template.csv" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Download className="size-4" aria-hidden /> Search term template
        </a>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(TOTAL_SALES_TEMPLATE)}`} download="elevanx-total-sales-template.csv" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Download className="size-4" aria-hidden /> Total sales template
        </a>
      </div>
      <p className="text-xs text-muted">
        Amazon: Sponsored Products campaign, advertised product or search term reports from Advertising Console → Reports, and the Business Report (Sales and Traffic by
        child item) for total sales. Flipkart: campaign, product (FSN) or keyword/query reports from the Ads console, and a sales report per SKU. Download one report covering
        the whole period you want to review: a new report of the same type replaces the last one.
      </p>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {sheet && file && totals ? (
        <div className="space-y-4 rounded-xl border border-line bg-canvas/60 p-4 text-sm">
          <p className="font-semibold text-navy-900">{file.name}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Marketplace" htmlFor="ads-mk">
              <Select id="ads-mk" value={marketplace} onChange={(e) => setMarketplace(e.target.value as AdsMarketplace)}>
                {ADS_MARKETPLACES.map((m) => (
                  <option key={m} value={m}>
                    {ADS_MARKETPLACE_LABELS[m]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="What's in this file?" htmlFor="ads-type">
              <Select id="ads-type" value={reportType} onChange={(e) => setReportType(e.target.value as AdsReportType)}>
                {ADS_REPORT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ADS_REPORT_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <ul className="space-y-1">
            {reportType === "total_sales" ? (
              <li>
                {plural(sheet.lines.length, "SKU line")}, {rs(Math.round(totals.sales))} of sales
              </li>
            ) : (
              <li>
                {plural(sheet.lines.length, "line")}: {rs(Math.round(totals.spend))} spend, {rs(Math.round(totals.sales))} ad sales, {plural(totals.orders, "order")}
              </li>
            )}
            {sheet.periodStart ? (
              <li>
                Dates: {sheet.periodStart} to {sheet.periodEnd}
              </li>
            ) : (
              <li className="text-muted">No dates in the file.</li>
            )}
            {sheet.skippedTotals ? <li className="text-muted">{plural(sheet.skippedTotals, "total row")} left out, so nothing is counted twice.</li> : null}
          </ul>

          {sheet.problems.length ? (
            <div className="text-amber-800">
              <p className="font-medium">{sheet.lines.length ? `${plural(sheet.problems.length, "row")} skipped:` : "This file can't be used yet:"}</p>
              <ul className="list-disc pl-5 text-xs">
                {sheet.problems.slice(0, 8).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {sheet.problems.length > 8 ? <li>and {sheet.problems.length - 8} more</li> : null}
              </ul>
            </div>
          ) : null}
          {tooBig ? <Alert tone="error">This file has more than {formatNumber(MAX_AD_LINES)} lines. Download a shorter period or a summary report.</Alert> : null}

          <Button type="button" onClick={save} disabled={pending || tooBig || !sheet.lines.length}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />} Save to ElevanX
          </Button>
        </div>
      ) : null}
    </div>
  );
}
