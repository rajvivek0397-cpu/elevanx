"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, FolderPlus, Loader2, RotateCw, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { setItemNotNeededAction, setUpWorkspaceAction, writeClientRequestAction } from "@/lib/actions/client-onboarding";
import type { SkippableItem } from "@/lib/domain/client-onboarding";

function useRun() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: true; message?: string } | { ok: false; error: string }>) =>
    start(async () => {
      setError(null);
      setNotice(null);
      const res = await fn();
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? null);
      router.refresh();
    });
  return { error, notice, pending, run };
}

/** Adds onboarding tasks for every open item, saves the brand's marketplaces and moves the brand to In progress. */
export function WorkspaceButton({ brandId, ready }: { brandId: string; ready: boolean }) {
  const { error, notice, pending, run } = useRun();
  return (
    <div className="space-y-3">
      <Button type="button" variant={ready ? "secondary" : "primary"} onClick={() => run(() => setUpWorkspaceAction(brandId))} disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : ready ? <RotateCw className="size-4" aria-hidden /> : <FolderPlus className="size-4" aria-hidden />}
        {ready ? "Add tasks for new gaps" : "Set up workspace"}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
    </div>
  );
}

/** Asks Claude to write the email and WhatsApp message for what is still missing. */
export function ClientRequestButton({ brandId, hasRequest, stale }: { brandId: string; hasRequest: boolean; stale: boolean }) {
  const { error, notice, pending, run } = useRun();
  return (
    <div className="space-y-3">
      <Button type="button" variant={hasRequest && !stale ? "secondary" : "primary"} onClick={() => run(() => writeClientRequestAction(brandId))} disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : hasRequest ? <RotateCw className="size-4" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
        {pending ? "Claude is writing… (under a minute)" : hasRequest ? "Rewrite message" : "Write request to client"}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
    </div>
  );
}

/** Marks a checklist item as not needed for this brand (e.g. no marketplace reports for a brand that isn't selling yet). */
export function NotNeededToggle({ brandId, item, notNeeded }: { brandId: string; item: SkippableItem; notNeeded: boolean }) {
  const { error, pending, run } = useRun();
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => run(() => setItemNotNeededAction({ brand_id: brandId, item, not_needed: !notNeeded }))}
        className="text-xs text-muted underline-offset-2 hover:text-navy-900 hover:underline disabled:opacity-60"
      >
        {pending ? "Saving…" : notNeeded ? "Needed after all" : "Not needed"}
      </button>
      {error ? <span className="text-xs text-red-700">{error}</span> : null}
    </span>
  );
}

export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
    >
      {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
      {copied ? "Copied" : label}
    </Button>
  );
}
