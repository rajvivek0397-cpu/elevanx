"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import type { ActionResult } from "@/lib/validation/shared";

/** A small text button that asks inline before running an action (no browser dialog). */
export function ConfirmAction({ label, confirmLabel, run }: { label: string; confirmLabel: string; run: () => Promise<ActionResult> }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const go = () =>
    start(async () => {
      try {
        const res = await run();
        if (!res.ok) return setError(res.error);
        setConfirming(false);
        router.refresh();
      } catch {
        setError("Couldn't reach ElevanX. Refresh the page and try again.");
      }
    });
  if (error) return <span className="text-xs text-red-700">{error}</span>;
  if (!confirming)
    return (
      <button type="button" onClick={() => setConfirming(true)} className="text-xs font-semibold text-muted hover:text-red-700">
        {label}
      </button>
    );
  return (
    <span className="inline-flex items-center gap-2 text-xs">
      <button type="button" onClick={go} disabled={pending} className="inline-flex items-center gap-1 font-semibold text-red-700 hover:text-red-800">
        {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null} {confirmLabel}
      </button>
      <button type="button" onClick={() => setConfirming(false)} className="text-muted hover:text-navy-900">
        Cancel
      </button>
    </span>
  );
}
