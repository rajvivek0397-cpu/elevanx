"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { deleteMarketplaceUploadAction } from "@/lib/actions/marketplace-reports";

/** Removes an uploaded marketplace report and its lines. Asks inline (no browser dialog) before removing. */
export function DeleteMarketplaceReportButton({ id, fileName }: { id: string; fileName: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const remove = () =>
    start(async () => {
      const res = await deleteMarketplaceUploadAction(id);
      if (!res.ok) return setError(res.error);
      router.refresh();
    });
  if (error) return <span className="text-xs text-red-700">{error}</span>;
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-1 text-xs text-muted hover:text-red-700" aria-label={`Remove ${fileName}`}>
        <Trash2 className="size-3.5" aria-hidden /> Remove
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-xs">
      <button type="button" onClick={remove} disabled={pending} className="inline-flex items-center gap-1 font-semibold text-red-700 hover:text-red-800">
        {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : null} Yes, remove
      </button>
      <button type="button" onClick={() => setConfirming(false)} className="text-muted hover:text-navy-900">
        Cancel
      </button>
    </span>
  );
}
