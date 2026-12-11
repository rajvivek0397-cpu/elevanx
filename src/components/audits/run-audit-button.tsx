"use client";

import { useState, useTransition } from "react";
import { Loader2, Play, RotateCcw } from "lucide-react";
import { runAuditAction } from "@/lib/actions/audits";
import { buttonClass } from "@/components/ui/button";

export function RunAuditButton({ jobId, retry = false, size = "sm" }: { jobId: string; retry?: boolean; size?: "sm" | "md" }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const Icon = pending ? Loader2 : retry ? RotateCcw : Play;
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await runAuditAction(jobId);
            if (!res.ok) setError(res.error);
          })
        }
        className={buttonClass(retry ? "secondary" : "primary", size)}
      >
        <Icon className={pending ? "size-4 animate-spin" : "size-4"} aria-hidden />
        {retry ? "Retry" : "Run"}
      </button>
      {error ? <span className="max-w-56 text-right text-xs text-red-600">{error}</span> : null}
    </span>
  );
}
