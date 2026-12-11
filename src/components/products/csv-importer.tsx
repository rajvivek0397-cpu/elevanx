"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Download, FileSpreadsheet, Loader2, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/field";
import { importProductsAction, previewImportAction } from "@/lib/actions/products";
import { checkSheetFile, readGrid, SHEET_ACCEPT } from "@/components/intelligence/read-grid";
import { safeAction } from "@/components/ui/safe-action";
import { CSV_TEMPLATE_HEADERS, mapHeaders, pickFields, type AnalyzedRow, type ImportAnalysis } from "@/lib/domain/product-csv";
import { MAX_IMPORT_FILE_BYTES, MAX_IMPORT_ROWS } from "@/lib/domain/constants";
import type { ImportResult } from "@/lib/services/products";

type Preview = Omit<ImportAnalysis, "valid">;

const STATUS_BADGE: Record<AnalyzedRow["status"], { tone: "green" | "red" | "amber"; label: string }> = {
  valid: { tone: "green", label: "Ready" },
  invalid: { tone: "red", label: "Invalid" },
  duplicate_in_file: { tone: "amber", label: "Duplicate in file" },
  duplicate_existing: { tone: "amber", label: "Already exists" },
};

function downloadTemplate() {
  const blob = new Blob([`${CSV_TEMPLATE_HEADERS.join(",")}\n`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "elevanx-products-template.csv";
  a.click();
  URL.revokeObjectURL(url);
}

export function CsvImporter({ brands, defaultBrandId }: { brands: { id: string; name: string }[]; defaultBrandId?: string }) {
  const [brandId, setBrandId] = useState(defaultBrandId && brands.some((b) => b.id === defaultBrandId) ? defaultBrandId : "");
  const [fileName, setFileName] = useState<string | null>(null);
  const [records, setRecords] = useState<Record<string, unknown>[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [pending, start] = useTransition();

  const reset = () => {
    setPreview(null);
    setResult(null);
    setError(null);
  };

  const runPreview = (bId: string, name: string, rows: Record<string, unknown>[]) =>
    start(async () => {
      const res = await safeAction(() => previewImportAction({ brand_id: bId, file_name: name, rows }));
      if (res.ok && res.data) setPreview(res.data);
      else if (!res.ok) setError(res.error);
    });

  const onFile = async (file: File | undefined) => {
    reset();
    setRecords(null);
    setFileName(null);
    if (!file) return;
    const bad = checkSheetFile(file, MAX_IMPORT_FILE_BYTES);
    if (bad) return setError(bad);

    let grid: unknown[][];
    try {
      grid = await readGrid(file);
    } catch (err) {
      return setError(`Couldn't read the file: ${err instanceof Error ? err.message : "unknown error"}. Open it in Excel, choose File > Save As > CSV, and upload that file.`);
    }
    const cell = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).trim());
    const fields = (grid[0] ?? []).map(cell);
    const { missing, mapping } = mapHeaders(fields);
    if (missing.length) {
      return setError(
        `Missing required column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. The first row of the file must hold the column names. Download the template to see the expected columns.`,
      );
    }
    const data = grid
      .slice(1)
      .filter((row) => row.some((c) => cell(c) !== ""))
      .map((row) => Object.fromEntries(fields.map((f, i) => [f, typeof row[i] === "number" ? row[i] : cell(row[i])])));
    if (!data.length) return setError("The file has no product rows.");
    if (data.length > MAX_IMPORT_ROWS) return setError(`The file has ${data.length} rows. The limit is ${MAX_IMPORT_ROWS} per upload.`);
    // Send only the mapped columns to the server, keyed by our field names.
    const rows = data.map((raw) => pickFields(raw, mapping) as Record<string, unknown>);
    setFileName(file.name);
    setRecords(rows);
    if (brandId) runPreview(brandId, file.name, rows);
  };

  const onImport = () =>
    start(async () => {
      if (!records || !fileName || !brandId) return;
      const res = await safeAction(() => importProductsAction({ brand_id: brandId, file_name: fileName, rows: records }));
      if (res.ok && res.data) {
        setResult(res.data);
        setPreview(null);
      } else if (!res.ok) setError(res.error);
    });

  const problemRows = useMemo(() => preview?.rows.filter((r) => r.status !== "valid") ?? [], [preview]);
  const visibleRows = showAll ? (preview?.rows ?? []) : problemRows;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="1. Choose brand and file"
          description="Required columns: sku, name, mrp, selling_price. Optional: category. Prices in rupees."
          action={
            <Button variant="ghost" size="sm" type="button" onClick={downloadTemplate}>
              <Download className="size-4" aria-hidden /> Template
            </Button>
          }
        />
        <CardBody className="grid gap-5 sm:grid-cols-2">
          <Field label="Brand" htmlFor="import-brand" required>
            <Select
              id="import-brand"
              value={brandId}
              onChange={(e) => {
                setBrandId(e.target.value);
                reset();
                if (records && fileName && e.target.value) runPreview(e.target.value, fileName, records);
              }}
            >
              <option value="" disabled>
                Select a brand
              </option>
              {brands.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="CSV or Excel file" htmlFor="import-file" hint={`Up to ${MAX_IMPORT_ROWS} rows and 2 MB.`} required>
            <input
              id="import-file"
              type="file"
              accept={SHEET_ACCEPT}
              onChange={(e) => {
                // Clear the chooser so picking the same file again (after fixing it, or after an error) still uploads it.
                void onFile(e.target.files?.[0]);
                e.target.value = "";
              }}
              className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-700 hover:file:bg-brand-100"
            />
          </Field>
        </CardBody>
      </Card>

      {error ? <Alert tone="error">{error}</Alert> : null}

      {pending && !preview && !result ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Checking rows and duplicate SKUs…
        </p>
      ) : null}

      {result ? (
        <Alert tone="success">
          <p className="font-medium">
            Imported {result.imported} of {result.analysis.counts.total} rows from {fileName}.
          </p>
          <p className="mt-1">
            {result.analysis.counts.duplicate_in_file + result.analysis.counts.duplicate_existing} duplicates and {result.analysis.counts.invalid} invalid rows were skipped.{" "}
            <Link href={`/products?brand=${brandId}`} className="font-medium underline">
              View products
            </Link>
          </p>
        </Alert>
      ) : null}

      {preview ? (
        <Card>
          <CardHeader
            title="2. Review and import"
            description={fileName ?? undefined}
            action={
              <Button type="button" onClick={onImport} disabled={pending || preview.counts.valid === 0}>
                {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />}
                Import {preview.counts.valid} product{preview.counts.valid === 1 ? "" : "s"}
              </Button>
            }
          />
          <CardBody className="flex flex-wrap gap-2 border-b border-line">
            <Badge tone="neutral">{preview.counts.total} rows</Badge>
            <Badge tone="green">{preview.counts.valid} ready</Badge>
            <Badge tone="amber">{preview.counts.duplicate_in_file} duplicate in file</Badge>
            <Badge tone="amber">{preview.counts.duplicate_existing} already in catalogue</Badge>
            <Badge tone="red">{preview.counts.invalid} invalid</Badge>
          </CardBody>
          {visibleRows.length ? (
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 border-b border-line bg-white text-xs uppercase tracking-wide text-muted">
                  <tr>
                    <th scope="col" className="px-5 py-2 font-medium">Line</th>
                    <th scope="col" className="px-5 py-2 font-medium">SKU</th>
                    <th scope="col" className="px-5 py-2 font-medium">Name</th>
                    <th scope="col" className="px-5 py-2 font-medium">Status</th>
                    <th scope="col" className="px-5 py-2 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {visibleRows.slice(0, 500).map((r) => (
                    <tr key={r.line}>
                      <td className="px-5 py-2 tabular-nums text-muted">{r.line}</td>
                      <td className="px-5 py-2 font-mono text-xs">{r.sku || "—"}</td>
                      <td className="max-w-[220px] truncate px-5 py-2">{r.name || "—"}</td>
                      <td className="px-5 py-2">
                        <Badge tone={STATUS_BADGE[r.status].tone}>{STATUS_BADGE[r.status].label}</Badge>
                      </td>
                      <td className="px-5 py-2 text-xs text-muted">{r.errors.join("; ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="flex items-center gap-2 px-5 py-6 text-sm text-muted">
              <FileSpreadsheet className="size-4" aria-hidden /> Every row is valid and none of the SKUs are duplicates.
            </p>
          )}
          <div className="border-t border-line px-5 py-3">
            <button type="button" className="text-sm font-medium text-brand-600 hover:text-brand-700" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show only rows with problems" : "Show all rows"}
            </button>
          </div>
        </Card>
      ) : null}
    </div>
  );
}
