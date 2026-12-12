"use client";

import { useState, useTransition } from "react";
import { Send } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { buttonClass } from "@/components/ui/button";
import { askBrandForMissingDetailsAction } from "@/lib/actions/listing-content";

/** Sends the brand a portal request listing every SKU's missing details. */
export function AskBrandButton({ runId, skus }: { runId: string; skus: number }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={pending || skus === 0}
        className={buttonClass("primary", "md")}
        onClick={() =>
          start(async () => {
            const res = await askBrandForMissingDetailsAction(runId);
            setResult(res.ok ? { ok: true, text: res.message ?? "Sent." } : { ok: false, text: res.error });
          })
        }
      >
        <Send className="size-4" aria-hidden /> {pending ? "Sending…" : `Ask the brand (${skus} SKU${skus === 1 ? "" : "s"})`}
      </button>
      {result ? <Alert tone={result.ok ? "success" : "error"}>{result.text}</Alert> : null}
    </div>
  );
}
