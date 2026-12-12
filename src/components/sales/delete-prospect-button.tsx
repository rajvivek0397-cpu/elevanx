"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { safeAction } from "@/components/ui/safe-action";
import { deleteProspectAction } from "@/lib/actions/sales";

/** Two-step delete (no browser pop-up). */
export function DeleteProspectButton({ id }: { id: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const res = await safeAction(() => deleteProspectAction(id));
      if (!res.ok) return setError(res.error);
      router.push("/sales");
    });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {confirming ? (
        <>
          <span className="text-sm text-muted">Delete this prospect, its emails and history?</span>
          <Button type="button" size="sm" variant="destructive" onClick={run} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />} Delete
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </>
      ) : (
        <Button type="button" size="sm" variant="danger" onClick={() => setConfirming(true)}>
          <Trash2 className="size-4" aria-hidden /> Delete prospect
        </Button>
      )}
      {error ? <span className="text-sm text-red-600">{error}</span> : null}
    </div>
  );
}
