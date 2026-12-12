"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2, Upload } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { checkSheetFile, readGrid, SHEET_ACCEPT } from "@/components/intelligence/read-grid";
import { safeAction } from "@/components/ui/safe-action";
import { importResearchFileAction } from "@/lib/actions/market-research";
import {
  guessResearchFile,
  MAX_RESEARCH_LINES,
  readCompetitorSheet,
  readKeywordSheet,
  RESEARCH_MARKETPLACE_LABELS,
  RESEARCH_MARKETPLACES,
  RESEARCH_UPLOAD_KIND_LABELS,
  type ResearchMarketplace,
  type ResearchUploadKind,
} from "@/lib/domain/market-research";
import { toKeywordTuple, toListingTuple } from "@/lib/validation/market-research";
import { formatNumber } from "@/lib/domain/format";

const COMPETITOR_TEMPLATE =
  "Brand,Title,ASIN / FSN,Price,MRP,Rating,Reviews,BSR,Monthly Sales,Monthly Revenue,URL\n" +
  "Competitor brand,Their product title,B0XXXXXXXX,1299,1999,4.2,1830,1450,900,1169100,https://www.amazon.in/dp/B0XXXXXXXX\n";
const KEYWORD_TEMPLATE = "Search Term,Search Volume,Competing Products\nsteel lunch box,45000,3200\n";

const plural = (n: number, word: string) => `${formatNumber(n)} ${word}${n === 1 ? "" : "s"}`;

/** Upload a competitor listing export or a search term file for one brand. */
export function ResearchUploader({ brandId, marketplaces }: { brandId: string; marketplaces: ResearchMarketplace[] }) {
  const router = useRouter();
  const [file, setFile] = useState<{ name: string; grid: unknown[][] } | null>(null);
  const [kind, setKind] = useState<ResearchUploadKind>("competitors");
  const [marketplace, setMarketplace] = useState<ResearchMarketplace>(marketplaces[0] ?? "amazon");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const sheet = useMemo(() => {
    if (!file) return null;
    if (kind === "competitors") {
      const s = readCompetitorSheet(file.grid);
      return { kind, count: s.lines.length, problems: s.problems, lines: s.lines.map(toListingTuple) } as const;
    }
    const s = readKeywordSheet(file.grid);
    return { kind, count: s.lines.length, problems: s.problems, lines: s.lines.map(toKeywordTuple) } as const;
  }, [file, kind]);

  const onFile = async (f: File | undefined) => {
    setError(null);
    setNotice(null);
    setFile(null);
    if (!f) return;
    const bad = checkSheetFile(f, 10 * 1024 * 1024);
    if (bad) return setError(bad);
    try {
      const grid = await readGrid(f);
      const guess = guessResearchFile(grid, f.name);
      setKind(guess.kind);
      setMarketplace(marketplaces.includes(guess.marketplace) || !marketplaces.length ? guess.marketplace : marketplaces[0]);
      setFile({ name: f.name.slice(0, 200), grid });
    } catch (err) {
      setError(`Couldn't read the file: ${err instanceof Error ? err.message : "unknown error"}.`);
    }
  };

  const tooBig = sheet ? sheet.count > MAX_RESEARCH_LINES : false;

  const save = () =>
    start(async () => {
      if (!sheet || !file) return;
      setError(null);
      const res = await safeAction(() => importResearchFileAction({ brand_id: brandId, kind: sheet.kind, marketplace, file_name: file.name, lines: sheet.lines }));
      if (!res.ok) return setError(res.error);
      setNotice(`Saved ${plural(res.data!.lines, sheet.kind === "competitors" ? "competitor listing" : "search term")} for ${RESEARCH_MARKETPLACE_LABELS[marketplace]}.`);
      setFile(null);
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="file"
          aria-label="Competitor listings or search term file"
          accept={SHEET_ACCEPT}
          onChange={(e) => {
            // Clear the chooser so picking the same file again still uploads it.
            void onFile(e.target.files?.[0]);
            e.target.value = "";
          }}
          className="block text-sm text-muted file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-2 file:text-sm file:font-medium file:text-brand-700 hover:file:bg-brand-100"
        />
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(COMPETITOR_TEMPLATE)}`} download="elevanx-competitor-listings-template.csv" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Download className="size-4" aria-hidden /> Competitor template
        </a>
        <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(KEYWORD_TEMPLATE)}`} download="elevanx-search-terms-template.csv" className="inline-flex items-center gap-1 text-sm font-medium text-brand-600 hover:text-brand-700">
          <Download className="size-4" aria-hidden /> Search term template
        </a>
      </div>
      <p className="text-xs text-muted">
        Competitor listings: a Helium 10 Black Box or X-Ray export, a Jungle Scout export, or the template filled in by hand from the marketplace search page (brand, title, price,
        rating, reviews). Search terms: Amazon Brand Analytics (Search Terms or Search Query Performance), a Helium 10 Magnet or Cerebro export, or the template. Ad search term
        reports already uploaded in Ads &amp; performance are used automatically. Excel, CSV or .txt.
      </p>

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {sheet && file ? (
        <div className="space-y-4 rounded-xl border border-line bg-canvas/60 p-4 text-sm">
          <p className="break-all font-semibold text-navy-900">{file.name}</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="What's in this file?" htmlFor="rs-kind">
              <Select id="rs-kind" value={kind} onChange={(e) => setKind(e.target.value as ResearchUploadKind)}>
                {(Object.keys(RESEARCH_UPLOAD_KIND_LABELS) as ResearchUploadKind[]).map((k) => (
                  <option key={k} value={k}>
                    {RESEARCH_UPLOAD_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Marketplace" htmlFor="rs-mk">
              <Select id="rs-mk" value={marketplace} onChange={(e) => setMarketplace(e.target.value as ResearchMarketplace)}>
                {RESEARCH_MARKETPLACES.map((m) => (
                  <option key={m} value={m}>
                    {RESEARCH_MARKETPLACE_LABELS[m]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <p>{plural(sheet.count, sheet.kind === "competitors" ? "competitor listing" : "search term")} found.</p>
          {sheet.problems.length ? (
            <div className="text-amber-800">
              <p className="font-medium">{sheet.count ? `${plural(sheet.problems.length, "row")} skipped:` : "This file can't be used yet:"}</p>
              <ul className="list-disc pl-5 text-xs">
                {sheet.problems.slice(0, 6).map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {sheet.problems.length > 6 ? <li>and {sheet.problems.length - 6} more</li> : null}
              </ul>
            </div>
          ) : null}
          {tooBig ? <Alert tone="error">This file has more than {formatNumber(MAX_RESEARCH_LINES)} lines. Keep the top results only, or split the file.</Alert> : null}
          <Button type="button" onClick={save} disabled={pending || tooBig || !sheet.count}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Upload className="size-4" aria-hidden />} Save to ElevanX
          </Button>
        </div>
      ) : null}
    </div>
  );
}
