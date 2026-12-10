"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { cancelAuditAction } from "@/lib/actions/audits";

export function CancelAuditButton({ jobId }: { jobId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await cancelAuditAction(jobId);
            if (!res.ok) setError(res.error);
          })
        }
        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted hover:bg-canvas hover:text-navy-900"
      >
        {pending ? <Loader2 className="size-3 animate-spin" aria-hidden /> : null}
        Cancel
      </button>
      {error ? <span className="text-xs text-red-600">{error}</span> : null}
    </span>
  );
}
