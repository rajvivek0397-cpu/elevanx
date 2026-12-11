"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, PenLine, RotateCw, Search, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { generateListingsAction } from "@/lib/actions/listing-content";
import { LISTING_STATUS_LABELS, type ListingStatus } from "@/lib/domain/listing-content";
import { LISTING_AI_BATCH_SIZE } from "@/lib/domain/constants";
import type { ListingRow } from "@/lib/services/listing-content";
import { cn } from "@/lib/cn";

type Filter = "all" | ListingStatus;
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "none", label: LISTING_STATUS_LABELS.none },
  { value: "draft", label: LISTING_STATUS_LABELS.draft },
  { value: "approved", label: LISTING_STATUS_LABELS.approved },
];
const STATUS_TONE: Record<ListingStatus, BadgeTone> = { none: "neutral", draft: "amber", approved: "green" };

/**
 * The SKU list for one analysis: pick SKUs (or all unwritten ones), have
 * Claude write them a few at a time with progress, then open each to review.
 */
export function ListingWorkbench({ runId, rows, canWrite, claudeReady }: { runId: string; rows: ListingRow[]; canWrite: boolean; claudeReady: boolean }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: rows.length, none: 0, draft: 0, approved: 0 };
    for (const r of rows) c[r.status] += 1;
    return c;
  }, [rows]);

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows
      .filter((r) => filter === "all" || r.status === filter)
      .filter((r) => !term || r.sku.toLowerCase().includes(term) || r.name.toLowerCase().includes(term));
  }, [rows, filter, q]);

  const running = progress !== null;
  const selectedRows = rows.filter((r) => selected.has(r.itemId));
  const unwritten = rows.filter((r) => r.status === "none");
  const rewritable = selectedRows.filter((r) => r.status === "draft");
  const allVisibleSelected = visible.length > 0 && visible.every((r) => selected.has(r.itemId));

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const toggleAll = () =>
    setSelected((s) => {
      const n = new Set(s);
      for (const r of visible) {
        if (allVisibleSelected) n.delete(r.itemId);
        else n.add(r.itemId);
      }
      return n;
    });

  const write = async (ids: string[], rewrite: boolean) => {
    if (!ids.length) return;
    if (rewrite && !window.confirm(`Rewrite ${ids.length} draft${ids.length === 1 ? "" : "s"}? Any edits to them will be replaced.`)) return;
    setError(null);
    setNotice(null);
    setProgress({ done: 0, total: ids.length });
    const totals = { written: 0, reused: 0, skipped: 0 };
    try {
      for (let i = 0; i < ids.length; i += LISTING_AI_BATCH_SIZE) {
        const res = await generateListingsAction({ run_id: runId, item_ids: ids.slice(i, i + LISTING_AI_BATCH_SIZE), rewrite });
        if (!res.ok) {
          setError(`${res.error} ${i ? `${i} of ${ids.length} were done; run it again to continue.` : ""}`.trim());
          return;
        }
        totals.written += res.data!.written;
        totals.reused += res.data!.reused;
        totals.skipped += res.data!.skipped;
        setProgress({ done: Math.min(i + LISTING_AI_BATCH_SIZE, ids.length), total: ids.length });
      }
      const parts = [`${totals.written} written`];
      if (totals.reused) parts.push(`${totals.reused} reused from earlier content (no AI cost)`);
      if (totals.skipped) parts.push(`${totals.skipped} skipped (already written or approved)`);
      setNotice(`Done: ${parts.join(", ")}. Open each SKU to review and approve.`);
      setSelected(new Set());
    } catch {
      setError("Lost connection while writing. Run it again to continue; finished SKUs are kept.");
    } finally {
      setProgress(null);
      router.refresh();
    }
  };

  const percent = progress ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div>
      {canWrite ? (
        <div className="space-y-3 border-b border-line px-6 py-4">
          {!claudeReady ? (
            <Alert tone="info">
              <strong className="font-semibold">AI writing is switched off.</strong> Add <code>ANTHROPIC_API_KEY</code> to the server&apos;s environment settings to turn it
              on.
            </Alert>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" onClick={() => write(unwritten.map((r) => r.itemId), false)} disabled={running || !claudeReady || !unwritten.length}>
              <Sparkles className="size-4" aria-hidden />
              {unwritten.length ? `Write all ${unwritten.length} unwritten SKUs` : "Every SKU has content"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => write(selectedRows.filter((r) => r.status === "none").map((r) => r.itemId), false)}
              disabled={running || !claudeReady || !selectedRows.some((r) => r.status === "none")}
            >
              <PenLine className="size-4" aria-hidden /> Write selected
            </Button>
            <Button type="button" variant="ghost" onClick={() => write(rewritable.map((r) => r.itemId), true)} disabled={running || !claudeReady || !rewritable.length}>
              <RotateCw className="size-4" aria-hidden /> Rewrite selected drafts
            </Button>
            <span className="text-xs text-muted">{selected.size ? `${selected.size} selected` : "Tick SKUs to write or rewrite only those."}</span>
          </div>
          {progress ? (
            <div>
              <div className="mb-1.5 flex justify-between text-xs text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="size-3.5 animate-spin" aria-hidden /> Writing listings: {progress.done} of {progress.total}
                </span>
                <span className="tabular-nums">{percent}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
                <div className="h-full rounded-full bg-gradient-to-r from-brand-400 to-brand-600 transition-all" style={{ width: `${Math.max(percent, 3)}%` }} />
              </div>
            </div>
          ) : null}
          {error ? <Alert tone="error">{error}</Alert> : null}
          {notice ? <Alert tone="success">{notice}</Alert> : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter SKUs">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={cn(
                "rounded-full px-3 py-1.5 text-sm font-semibold transition-colors",
                filter === f.value ? "bg-navy-900 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200",
              )}
            >
              {f.label} <span className="tabular-nums opacity-70">{counts[f.value]}</span>
            </button>
          ))}
        </div>
        <label className="relative block w-full sm:w-64">
          <span className="sr-only">Search SKU or title</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SKU or title" className="pl-9" />
        </label>
      </div>

      {visible.length ? (
        <div className="max-h-[720px] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-10 border-b border-line bg-white text-xs uppercase tracking-wide text-muted">
              <tr>
                {canWrite ? (
                  <th scope="col" className="w-10 px-3 py-2">
                    <input type="checkbox" aria-label="Select all shown" checked={allVisibleSelected} onChange={toggleAll} className="size-4 accent-brand-500" />
                  </th>
                ) : null}
                <th scope="col" className="px-3 py-2 font-medium">SKU</th>
                <th scope="col" className="px-3 py-2 font-medium">Amazon title (or sheet title)</th>
                <th scope="col" className="px-3 py-2 font-medium">Status</th>
                <th scope="col" className="px-3 py-2 font-medium">Checks</th>
                <th scope="col" className="px-3 py-2 font-medium">
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((r) => (
                <tr key={r.itemId} className={cn("hover:bg-canvas/60", selected.has(r.itemId) && "bg-brand-50/40")}>
                  {canWrite ? (
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label={`Select ${r.sku}`}
                        checked={selected.has(r.itemId)}
                        onChange={() => toggle(r.itemId)}
                        className="size-4 accent-brand-500"
                      />
                    </td>
                  ) : null}
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs">{r.sku || "—"}</td>
                  <td className="max-w-[420px] truncate px-3 py-2.5">
                    {r.title ?? <span className="text-muted">{r.name || "No title"}</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <Badge tone={STATUS_TONE[r.status]}>{LISTING_STATUS_LABELS[r.status]}</Badge>
                    {r.reused ? <span className="ml-2 text-xs text-muted">reused</span> : null}
                    {r.edited ? <span className="ml-2 text-xs text-muted">edited</span> : null}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-xs">
                    {r.status === "none" ? (
                      <span className="text-muted">—</span>
                    ) : r.warnings ? (
                      <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                        <AlertTriangle className="size-3.5" aria-hidden /> {r.warnings} to check
                      </span>
                    ) : (
                      <span className="text-emerald-700">All clear</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right">
                    <Link href={`/listings/${runId}/${r.itemId}`} className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                      {r.status === "draft" ? "Review" : "Open"}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-6 py-10 text-center text-sm text-muted">No SKUs match.</p>
      )}
    </div>
  );
}
