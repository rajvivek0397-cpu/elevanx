"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { ScorePill } from "./score";
import { cn } from "@/lib/cn";

export type SkuRow = {
  id: string;
  line: number;
  sku: string;
  name: string;
  readiness: number;
  completeness: number;
  missing: string[];
  issues: { severity: "critical" | "warning" | "info"; title: string; message: string }[];
  ai: { category: string; type: string; opportunity: string; priority: "high" | "medium" | "low"; inferred: string[]; relevantMissing: string[] } | null;
};

type Filter = "all" | "critical" | "work" | "ready";
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "critical", label: "Urgent fixes" },
  { value: "work", label: "Needs work" },
  { value: "ready", label: "Ready to list" },
];

const bucket = (r: SkuRow): Filter =>
  r.readiness < 50 || r.issues.some((i) => i.severity === "critical") ? "critical" : r.readiness < 80 ? "work" : "ready";

const SEVERITY_TONE = { critical: "red", warning: "amber", info: "neutral" } as const;
const PRIORITY_TONE = { high: "red", medium: "amber", low: "neutral" } as const;

export function SkuTable({ rows }: { rows: SkuRow[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: rows.length, critical: 0, work: 0, ready: 0 };
    for (const r of rows) c[bucket(r)] += 1;
    return c;
  }, [rows]);

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    return rows
      .filter((r) => filter === "all" || bucket(r) === filter)
      .filter((r) => !term || r.sku.toLowerCase().includes(term) || r.name.toLowerCase().includes(term))
      .sort((a, b) => a.readiness - b.readiness || a.line - b.line);
  }, [rows, filter, q]);

  return (
    <div>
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
                <th scope="col" className="w-8 px-3 py-2" />
                <th scope="col" className="px-3 py-2 font-medium">SKU</th>
                <th scope="col" className="px-3 py-2 font-medium">Title</th>
                <th scope="col" className="px-3 py-2 font-medium">Readiness</th>
                <th scope="col" className="px-3 py-2 font-medium">Problems</th>
                <th scope="col" className="px-3 py-2 font-medium">AI category</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {visible.map((r) => {
                const isOpen = open === r.id;
                const critical = r.issues.filter((i) => i.severity === "critical").length;
                return (
                  <Fragment key={r.id}>
                    <tr className={cn("cursor-pointer hover:bg-canvas/60", isOpen && "bg-canvas/60")} onClick={() => setOpen(isOpen ? null : r.id)}>
                      <td className="px-3 py-2.5 text-muted">
                        <button type="button" aria-expanded={isOpen} aria-label={`Details for ${r.sku}`} onClick={(e) => (e.stopPropagation(), setOpen(isOpen ? null : r.id))}>
                          {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs">{r.sku || "—"}</td>
                      <td className="max-w-[320px] truncate px-3 py-2.5">{r.name || <span className="text-muted">No title</span>}</td>
                      <td className="px-3 py-2.5">
                        <ScorePill score={r.readiness} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-muted">
                        {r.missing.length} missing · {r.issues.length} issue{r.issues.length === 1 ? "" : "s"}
                        {critical ? <span className="ml-1 font-semibold text-red-700">({critical} urgent)</span> : null}
                      </td>
                      <td className="max-w-[260px] truncate px-3 py-2.5 text-xs text-muted">{r.ai?.category || "—"}</td>
                    </tr>
                    {isOpen ? (
                      <tr className="bg-canvas/40">
                        <td />
                        <td colSpan={5} className="px-3 pb-5 pt-2">
                          <div className="grid gap-5 md:grid-cols-3">
                            <div>
                              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Missing details</p>
                              {r.missing.length ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {r.missing.map((m) => (
                                    <Badge key={m} tone={r.ai && !r.ai.relevantMissing.includes(m) ? "neutral" : "amber"}>
                                      {m}
                                    </Badge>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-sm text-muted">Nothing missing.</p>
                              )}
                              {r.ai?.inferred.length ? (
                                <p className="mt-2 text-xs text-muted">Found in the text: {r.ai.inferred.join("; ")}</p>
                              ) : null}
                              <p className="mt-2 text-xs text-muted">Completeness {r.completeness}% · Row {r.line} in the sheet</p>
                            </div>
                            <div>
                              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Problems</p>
                              {r.issues.length ? (
                                <ul className="space-y-1.5">
                                  {r.issues.map((i, idx) => (
                                    <li key={idx} className="flex items-start gap-2">
                                      <Badge tone={SEVERITY_TONE[i.severity]} className="shrink-0">
                                        {i.title}
                                      </Badge>
                                      <span className="text-xs text-muted">{i.message}</span>
                                    </li>
                                  ))}
                                </ul>
                              ) : (
                                <p className="text-sm text-muted">No problems found.</p>
                              )}
                            </div>
                            <div>
                              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">AI note</p>
                              {r.ai ? (
                                <div className="space-y-1.5 text-sm">
                                  <p>
                                    <span className="font-medium">{r.ai.type || "—"}</span>{" "}
                                    <Badge tone={PRIORITY_TONE[r.ai.priority]}>{r.ai.priority} priority</Badge>
                                  </p>
                                  {r.ai.category ? <p className="text-xs text-muted">{r.ai.category}</p> : null}
                                  {r.ai.opportunity ? <p>{r.ai.opportunity}</p> : null}
                                </div>
                              ) : (
                                <p className="text-sm text-muted">Run the AI analysis to see this.</p>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-6 py-10 text-center text-sm text-muted">No SKUs match.</p>
      )}
    </div>
  );
}
