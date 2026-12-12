"use client";

import { useActionState, useState, useTransition } from "react";
import { Check, EyeOff, Loader2, Pencil, RotateCcw, X } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { editFindingAction, reviewAuditAction, setFindingReviewAction } from "@/lib/actions/audits";
import type { ActionResult } from "@/lib/validation/shared";

type Review = "pending" | "approved" | "rejected";

/** Approve / reject / reopen a finished audit. */
export function ReviewPanel({ jobId, status }: { jobId: string; status: Review }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const run = (decision: Review) =>
    start(async () => {
      setResult(await reviewAuditAction(jobId, decision, note));
    });
  return (
    <div className="space-y-3">
      {status === "pending" ? (
        <>
          <label htmlFor="review-note" className="block text-sm font-semibold text-navy-800">
            Note (optional, for your team)
          </label>
          <textarea
            id="review-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={1000}
            rows={2}
            className="block w-full rounded-xl border border-line bg-white px-3.5 py-2 text-sm text-navy-900 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-100"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => run("approved")} className={buttonClass("primary", "md")}>
              {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />}
              Approve for client
            </button>
            <button type="button" disabled={pending} onClick={() => run("rejected")} className={buttonClass("danger", "md")}>
              <X className="size-4" aria-hidden /> Reject report
            </button>
          </div>
        </>
      ) : (
        <button type="button" disabled={pending} onClick={() => run("pending")} className={buttonClass("secondary", "sm")}>
          {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <RotateCcw className="size-4" aria-hidden />}
          {status === "approved" ? "Withdraw approval" : "Reopen for review"}
        </button>
      )}
      {result ? <p className={result.ok ? "text-sm text-emerald-700" : "text-sm text-red-600"}>{result.ok ? result.message : result.error}</p> : null}
    </div>
  );
}

const SEVERITIES = ["critical", "high", "medium", "low"] as const;

/** Edit, hide or restore one finding. */
export function FindingControls({
  finding,
}: {
  finding: { id: string; title: string; severity: (typeof SEVERITIES)[number]; business_impact: string | null; recommendation: string | null; review_status: Review };
}) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [state, formAction, saving] = useActionState(editFindingAction.bind(null, finding.id), null);
  const hidden = finding.review_status === "rejected";

  const toggle = () =>
    start(async () => {
      const res = await setFindingReviewAction(finding.id, hidden ? "pending" : "rejected");
      setError(res.ok ? null : res.error);
    });

  const input = "block w-full rounded-xl border border-line bg-white px-3 py-1.5 text-sm text-navy-900 focus:border-brand-400 focus:outline-none focus:ring-4 focus:ring-brand-100";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => setEditing((v) => !v)} className={buttonClass("ghost", "sm")}>
          <Pencil className="size-3.5" aria-hidden /> {editing ? "Close" : "Edit"}
        </button>
        <button type="button" disabled={pending} onClick={toggle} className={buttonClass("ghost", "sm")}>
          {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : hidden ? <RotateCcw className="size-3.5" aria-hidden /> : <EyeOff className="size-3.5" aria-hidden />}
          {hidden ? "Show to client" : "Hide from client"}
        </button>
      </div>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
      {editing ? (
        <form action={formAction} className="space-y-2 rounded-xl bg-canvas p-3">
          <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
            <label className="text-xs font-semibold text-navy-800">
              Title
              <input name="title" defaultValue={finding.title} maxLength={200} required className={input} />
            </label>
            <label className="text-xs font-semibold text-navy-800">
              Severity
              <select name="severity" defaultValue={finding.severity} className={input}>
                {SEVERITIES.map((s) => (
                  <option key={s} value={s}>
                    {s.charAt(0).toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-xs font-semibold text-navy-800">
            Why it matters
            <textarea name="business_impact" defaultValue={finding.business_impact ?? ""} maxLength={2000} rows={2} className={input} />
          </label>
          <label className="block text-xs font-semibold text-navy-800">
            Fix
            <textarea name="recommendation" defaultValue={finding.recommendation ?? ""} maxLength={2000} rows={2} className={input} />
          </label>
          <div className="flex items-center gap-3">
            <button type="submit" disabled={saving} className={buttonClass("primary", "sm")}>
              {saving ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null} Save
            </button>
            {state ? <span className={state.ok ? "text-xs text-emerald-700" : "text-xs text-red-600"}>{state.ok ? state.message : state.error}</span> : null}
          </div>
        </form>
      ) : null}
    </div>
  );
}
