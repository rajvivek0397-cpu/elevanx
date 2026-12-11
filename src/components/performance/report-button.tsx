"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCw, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { writePerformanceReportAction } from "@/lib/actions/marketplace-performance";

export function PerformanceReportButton({ brandId, hasReport, stale }: { brandId: string; hasReport: boolean; stale: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      const res = await writePerformanceReportAction(brandId);
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? null);
      router.refresh();
    });
  return (
    <div className="space-y-3">
      <Button type="button" onClick={run} disabled={pending} variant={hasReport && !stale ? "secondary" : "primary"}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : hasReport ? <RotateCw className="size-4" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
        {pending ? "Claude is writing… (up to a minute)" : hasReport ? "Rewrite report" : "Write performance report"}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
    </div>
  );
}
