"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { checkSheetFile, readGrid, SHEET_ACCEPT } from "@/components/intelligence/read-grid";
import { safeAction } from "@/components/ui/safe-action";
import { importPricingSheetAction } from "@/lib/actions/pricing";
import { MAX_PRICING_SHEET_ROWS, readPricingSheet, type PricingSheet } from "@/lib/domain/pricing-sheet";

const TEMPLATE =
  "SKU,Unit cost,Packaging cost,Other cost,Marketplace,Competitor,Competitor product,Price,Link,Date\n" +
  "YOUR-SKU-1,350,20,0,Amazon,Competitor brand,Their product title,849,https://www.amazon.in/dp/...,2026-12-11\n" +
  "YOUR-SKU-1,,,,Flipkart,Another brand,,799,,\n";

/** Upload costs and/or competitor prices for the SKUs of one analysis. */
export function PricingSheetUploader({ runId, skus }: { runId: string; skus: string[] }) {
  const router = useRouter();
  const [fileName, setFileName] = useState<string | null>(null);
  const [sheet, setSheet] = useState<PricingSheet | null>(null);
  const [replace, setReplace] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const known = new Set(skus);

  const onFile = async (file: File | undefined) => {
    setError(null);
    setNotice(null);
    setSheet(null);
    if (!file) return;
    const bad = checkSheetFile(file, 5 * 1024 * 1024);
    if (bad) return setError(bad);
    try {
      const parsed = readPricingSheet(await readGrid(file));
      if (parsed.costs.length + parsed.competitors.length > MAX_PRICING_SHEET_ROWS) return setError(`The file has more than ${MAX_PRICING_SHEET_ROWS} rows. Split it.`);
      setFileName(file.name);
      setSheet(parsed);
    } catch (err) {
      setError(`Couldn't read the file: ${err instanceof Error ? err.message : "unknown error"}.`);
    }
  };

  const save = () =>
    start(async () => {
      if (!sheet) return;
      setError(null);
      const res = await safeAction(() => importPricingSheetAction({ run_id: runId, costs: sheet.costs, competitors: sheet.competitors, replace_competitors: replace }));
      if (!res.ok) return setError(res.error);
      const r = res.data!;
      setNotice(
        `Saved ${r.costs} cost${r.costs === 1 ? "" : "s"} and ${r.competitors} competitor price${r.competitors === 1 ? "" : "s"}` +
          (r.removed ? `, replacing ${r.removed} older price${r.removed === 1 ? "" : "s"}` : "") +
          (r.unknownSkus ? `. ${r.unknownSkus} SKU${r.unknownSkus === 1 ? " isn't" : "s aren't"} in this analysis but were kept for the brand` : "") +
          ".",
      );
      setSheet(null);
      setFileName(null);
      router.refresh();
    });

  const unknown = sheet ? new Set([...sheet.costs, ...sheet.competitors].map((r) => r.sku).filter((s) => !known.has(s))).size : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          aria-label="Pricing sheet"
          accept={SHEET_ACCEPT}
          onChange={(e) => {
                // Clear the chooser so picking the same file again (after fixing it, or after an error) still uploads it.
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
          className="block text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-700 hover:file:bg-brand-100"
        />
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`} download="elevanx-pricing-template.csv" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Download className="size-4" aria-hidden /> Download a template
        </a>
      </div>
      <p className="text-xs text-muted">
        One row per SKU and competitor. Columns: SKU, Unit cost (excluding GST), Packaging cost, Other cost, Marketplace, Competitor, Competitor product, Price, Link, Date. Costs only, competitor prices only, or both
        are fine. Type competitor prices in from what you see on the marketplace: ElevanX never scrapes marketplaces.
      </p>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {sheet ? (
        <div className="space-y-3 rounded-xl border border-line bg-canvas/60 p-4 text-sm">
          <p className="font-semibold text-navy-900">{fileName}</p>
          <ul className="space-y-1">
            <li>{sheet.costs.length} SKU cost{sheet.costs.length === 1 ? "" : "s"}</li>
            <li>{sheet.competitors.length} competitor price{sheet.competitors.length === 1 ? "" : "s"}</li>
            {unknown ? <li className="text-amber-800">{unknown} SKU{unknown === 1 ? " is" : "s are"} not in this analysis (they will be saved for the brand anyway)</li> : null}
          </ul>
          {sheet.problems.length ? (
            <div className="text-amber-800">
              <p className="font-medium">{sheet.problems.length} row{sheet.problems.length === 1 ? "" : "s"} skipped:</p>
              <ul className="list-disc pl-5 text-xs">
                {sheet.problems.slice(0, 8).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {sheet.problems.length > 8 ? <li>and {sheet.problems.length - 8} more</li> : null}
              </ul>
            </div>
          ) : null}
          {sheet.competitors.length ? (
            <label className="flex items-center gap-2">
              <input type="checkbox" className="size-4 accent-brand-600" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
              Replace the earlier competitor prices of these SKUs
            </label>
          ) : null}
          <Button type="button" onClick={save} disabled={pending || (!sheet.costs.length && !sheet.competitors.length)}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />} Save to ElevanX
          </Button>
        </div>
      ) : null}
    </div>
  );
}
