"use client";

import { useState, useTransition } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { deleteProductAction } from "@/lib/actions/products";

/** Two-step delete (no browser confirm dialog). */
export function DeleteProductButton({ productId, sku }: { productId: string; sku: string }) {
  const [armed, setArmed] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (!armed) {
    return (
      <button type="button" onClick={() => setArmed(true)} className="rounded-md p-1.5 text-muted hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${sku}`}>
        <Trash2 className="size-4" />
      </button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await deleteProductAction(productId);
            if (!res.ok) setError(res.error);
          })
        }
        className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-700"
      >
        {pending ? <Loader2 className="size-3 animate-spin" /> : null} Delete
      </button>
      <button type="button" onClick={() => setArmed(false)} className="rounded-md px-2 py-1 text-xs text-muted hover:bg-canvas">
        Cancel
      </button>
      {error ? <span className="text-xs text-red-600">{error}</span> : null}
    </span>
  );
}
