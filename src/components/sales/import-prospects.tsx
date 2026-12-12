"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileUp, Loader2 } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { safeAction } from "@/components/ui/safe-action";
import { checkSheetFile, readGrid, SHEET_ACCEPT } from "@/components/intelligence/read-grid";
import { importProspectsAction } from "@/lib/actions/sales";
import { parseProspectGrid, type ProspectImportRow } from "@/lib/domain/sales";

/** Reads a CSV or Excel list of prospects in the browser, shows a preview, then imports it. */
export function ImportProspects() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ProspectImportRow[] | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const pick = async (file: File | undefined) => {
    setError(null);
    setNotice(null);
    setRows(null);
    if (!file) return;
    const bad = checkSheetFile(file, 5 * 1024 * 1024);
    if (bad) return setError(bad);
    try {
      const grid = await readGrid(file, (g) => parseProspectGrid(g).rows.length);
      const parsed = parseProspectGrid(grid);
      if (parsed.error) return setError(parsed.error);
      setRows(parsed.rows);
      setSkipped(parsed.skipped);
      setFileName(file.name);
    } catch (err) {
      setError(`Couldn't read the file: ${err instanceof Error ? err.message : "unknown error"}.`);
    }
  };

  const save = () =>
    start(async () => {
      if (!rows) return;
      const res = await safeAction(() => importProspectsAction({ rows }));
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? "Imported.");
      setRows(null);
      if (input.current) input.current.value = "";
      router.refresh();
    });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">
        A list with a header row. Only a <strong>Company</strong> (or Brand) column is needed. ElevanX also reads Website, Category, City, Contact, Role, Email, Phone and Notes
        columns, in any order. Brands already in the pipeline are skipped.
      </p>
      <input
        ref={input}
        type="file"
        accept={SHEET_ACCEPT}
        onChange={(e) => pick(e.target.files?.[0])}
        className="block w-full text-sm text-muted file:mr-4 file:rounded-full file:border-0 file:bg-brand-50 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-brand-700 hover:file:bg-brand-100"
      />
      {rows ? (
        <div className="space-y-3">
          <p className="text-sm text-navy-800">
            <strong>{rows.length}</strong> prospect{rows.length === 1 ? "" : "s"} found in {fileName}
            {skipped ? `, ${skipped} row${skipped === 1 ? "" : "s"} skipped (no name or repeated)` : ""}.
          </p>
          <div className="max-h-56 overflow-auto rounded-xl border border-line">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-canvas text-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Company</th>
                  <th className="px-3 py-2 font-medium">Website</th>
                  <th className="px-3 py-2 font-medium">City</th>
                  <th className="px-3 py-2 font-medium">Contact</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.slice(0, 50).map((r) => (
                  <tr key={r.company_name}>
                    <td className="px-3 py-1.5 font-medium text-navy-900">{r.company_name}</td>
                    <td className="px-3 py-1.5 text-muted">{r.website_url ?? "–"}</td>
                    <td className="px-3 py-1.5 text-muted">{r.city ?? "–"}</td>
                    <td className="px-3 py-1.5 text-muted">{[r.contact_name, r.contact_email].filter(Boolean).join(" · ") || "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length > 50 ? <p className="text-xs text-muted">Showing the first 50.</p> : null}
          <Button type="button" onClick={save} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileUp className="size-4" aria-hidden />} Import {rows.length} prospect{rows.length === 1 ? "" : "s"}
          </Button>
        </div>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
    </div>
  );
}
