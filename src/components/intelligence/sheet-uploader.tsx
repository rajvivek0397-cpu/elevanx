"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Papa from "papaparse";
import { CheckCircle2, Loader2, Sparkles, XCircle } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Select } from "@/components/ui/field";
import { createIntelligenceRunAction } from "@/lib/actions/product-intelligence";
import {
  ATTRIBUTES,
  gridToRecords,
  mapColumns,
  missingRequiredColumns,
  type ColumnMapping,
} from "@/lib/domain/product-intelligence";
import { MAX_INTELLIGENCE_FILE_BYTES, MAX_INTELLIGENCE_ROWS } from "@/lib/domain/constants";

type Parsed = { fileName: string; headers: string[]; rows: Record<string, unknown>[]; headerLine: number; mapping: ColumnMapping };

async function readGrid(file: File): Promise<unknown[][]> {
  if (/\.xlsx$/i.test(file.name)) {
    const { default: readXlsxFile } = await import("read-excel-file/universal-single-thread");
    const sheets = await readXlsxFile(file);
    // Use the sheet with the most rows: templates often start with an instructions tab.
    const best = sheets.reduce((a, b) => (b.data.length > a.data.length ? b : a), sheets[0]);
    return (best?.data ?? []) as unknown[][];
  }
  return new Promise((resolve, reject) => {
    Papa.parse<unknown[]>(file, {
      header: false,
      skipEmptyLines: "greedy",
      complete: (out) => resolve(out.data),
      error: (err) => reject(err),
    });
  });
}

export function SheetUploader({ brands, defaultBrandId }: { brands: { id: string; name: string }[]; defaultBrandId?: string }) {
  const router = useRouter();
  const [brandId, setBrandId] = useState(defaultBrandId && brands.some((b) => b.id === defaultBrandId) ? defaultBrandId : "");
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [pending, start] = useTransition();

  const onFile = async (file: File | undefined) => {
    setError(null);
    setParsed(null);
    if (!file) return;
    if (/\.xls$/i.test(file.name)) return setError("Old .xls files aren't supported. In Excel, use File > Save As > .xlsx, then upload again.");
    if (!/\.(csv|xlsx)$/i.test(file.name)) return setError("Please choose an Excel (.xlsx) or CSV file.");
    if (file.size > MAX_INTELLIGENCE_FILE_BYTES) return setError("The file is larger than 5 MB. Remove image columns you don't need, or split it.");

    setReading(true);
    try {
      const grid = await readGrid(file);
      const { headers, records, headerLine } = gridToRecords(grid);
      const mapping = mapColumns(headers);
      const missing = missingRequiredColumns(mapping);
      if (missing.length) {
        return setError(
          `Couldn't find a ${missing.map((k) => ATTRIBUTES.find((a) => a.key === k)?.label).join(" or ")} column in the first 10 rows. Name the columns, for example "SKU" and "Product name".`,
        );
      }
      if (!records.length) return setError("The sheet has a header row but no products below it.");
      if (records.length > MAX_INTELLIGENCE_ROWS) return setError(`The sheet has ${records.length} products. The limit is ${MAX_INTELLIGENCE_ROWS} per analysis; split it into smaller files.`);
      setParsed({ fileName: file.name, headers, rows: records, headerLine, mapping });
    } catch (err) {
      setError(`Couldn't read the file: ${err instanceof Error ? err.message : "unknown error"}. Check it opens in Excel.`);
    } finally {
      setReading(false);
    }
  };

  const onAnalyse = () =>
    start(async () => {
      if (!parsed || !brandId) return;
      setError(null);
      const res = await createIntelligenceRunAction({ brand_id: brandId, file_name: parsed.fileName, headers: parsed.headers, rows: parsed.rows });
      if (res.ok && res.data) router.push(`/intelligence/${res.data.id}`);
      else if (!res.ok) setError(res.error);
    });

  const found = parsed
    ? ATTRIBUTES.filter(
        (a) =>
          parsed.mapping.fields[a.key] ||
          (a.key === "bullets" && parsed.mapping.bulletColumns.length) ||
          (a.key === "images" && parsed.mapping.imageColumns.length),
      )
    : [];
  const notFound = parsed ? ATTRIBUTES.filter((a) => !found.includes(a)) : [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title="1. Choose brand and SKU sheet"
          description="Upload the brand's product master as Excel (.xlsx) or CSV. Any column names work; we recognise common marketplace names."
        />
        <CardBody className="grid gap-5 sm:grid-cols-2">
          <Field label="Brand" htmlFor="pi-brand" required>
            <Select id="pi-brand" value={brandId} onChange={(e) => setBrandId(e.target.value)}>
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
          <Field label="SKU sheet" htmlFor="pi-file" hint={`Up to ${MAX_INTELLIGENCE_ROWS} products and 5 MB.`} required>
            <input
              id="pi-file"
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => onFile(e.target.files?.[0])}
              className="block w-full text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-700 hover:file:bg-brand-100"
            />
          </Field>
        </CardBody>
      </Card>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {reading ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Reading the sheet…
        </p>
      ) : null}

      {parsed ? (
        <Card>
          <CardHeader
            title="2. Check the columns we found"
            description={`${parsed.fileName} · ${parsed.rows.length} products · header on row ${parsed.headerLine}`}
            action={
              <Button type="button" onClick={onAnalyse} disabled={pending || !brandId}>
                {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
                Analyse {parsed.rows.length} products
              </Button>
            }
          />
          <CardBody className="grid gap-6 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-sm font-semibold text-navy-900">Found in the sheet</p>
              <ul className="space-y-1.5 text-sm">
                {found.map((a) => (
                  <li key={a.key} className="flex items-center gap-2">
                    <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden />
                    <span className="font-medium">{a.label}</span>
                    <span className="truncate text-xs text-muted">
                      {a.key === "bullets" && parsed.mapping.bulletColumns.length
                        ? `${parsed.mapping.bulletColumns.length + (parsed.mapping.fields.bullets ? 1 : 0)} columns`
                        : a.key === "images" && parsed.mapping.imageColumns.length
                          ? `${parsed.mapping.imageColumns.length + (parsed.mapping.fields.images ? 1 : 0)} columns`
                          : `"${parsed.mapping.fields[a.key]}"`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-2 text-sm font-semibold text-navy-900">Not in the sheet</p>
              <ul className="space-y-1.5 text-sm">
                {notFound.map((a) => (
                  <li key={a.key} className="flex items-center gap-2">
                    <XCircle className="size-4 shrink-0 text-slate-400" aria-hidden />
                    <span>{a.label}</span>
                    {a.importance === "required" ? <Badge tone="amber">Needed to list</Badge> : null}
                  </li>
                ))}
              </ul>
              {parsed.mapping.unmapped.length ? (
                <p className="mt-4 text-xs text-muted">
                  Other columns kept as extra details: {parsed.mapping.unmapped.slice(0, 12).join(", ")}
                  {parsed.mapping.unmapped.length > 12 ? ` and ${parsed.mapping.unmapped.length - 12} more` : ""}.
                </p>
              ) : null}
            </div>
          </CardBody>
          {!brandId ? <p className="border-t border-line px-6 py-3 text-sm text-muted">Choose a brand to continue.</p> : null}
        </Card>
      ) : null}
    </div>
  );
}
