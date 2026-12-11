"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCw, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { runIntelligenceAiStepAction } from "@/lib/actions/product-intelligence";

/**
 * Runs the AI step one small piece at a time (a batch of products, then the
 * summary) so no single request runs long, and shows progress as it goes.
 */
export function AiRunner({
  runId,
  total,
  pending: initialPending,
  failedMessage,
  canWrite,
}: {
  runId: string;
  total: number;
  pending: number;
  failedMessage: string | null;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [pending, setPending] = useState(initialPending);
  const [stage, setStage] = useState<"products" | "summary">(initialPending ? "products" : "summary");
  const [error, setError] = useState<string | null>(failedMessage);

  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      for (let guard = 0; guard < 200; guard++) {
        const res = await runIntelligenceAiStepAction(runId);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        const step = res.data!;
        if (step.done) {
          router.refresh();
          return;
        }
        setPending(step.remaining);
        if (step.remaining === 0) setStage("summary");
      }
    } catch {
      setError("Lost connection while running the AI step. Click continue to pick up where it stopped.");
    } finally {
      setRunning(false);
    }
  };

  const done = total - pending;
  const percent = total ? Math.round((done / total) * 100) : 0;
  const started = done > 0 || Boolean(failedMessage);

  return (
    <div className="space-y-4">
      {running || started ? (
        <div>
          <div className="mb-1.5 flex justify-between text-xs text-muted">
            <span>
              {stage === "products" ? `Categorising products: ${done} of ${total}` : "Writing catalogue opportunities…"}
            </span>
            <span className="tabular-nums">{stage === "products" ? `${percent}%` : ""}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
            <div className="h-full rounded-full bg-gradient-to-r from-brand-400 to-brand-600 transition-all" style={{ width: `${stage === "products" ? percent : 100}%` }} />
          </div>
        </div>
      ) : null}

      {error ? <Alert tone="error">{error}</Alert> : null}

      {canWrite ? (
        <Button type="button" onClick={run} disabled={running}>
          {running ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : started ? (
            <RotateCw className="size-4" aria-hidden />
          ) : (
            <Sparkles className="size-4" aria-hidden />
          )}
          {running ? "Running…" : started ? "Continue AI analysis" : "Run AI analysis"}
        </Button>
      ) : (
        <p className="text-sm text-muted">Ask a team member with edit access to run the AI analysis.</p>
      )}
    </div>
  );
}
