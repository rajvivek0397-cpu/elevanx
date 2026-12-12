"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RotateCw, ScanSearch } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { safeAction } from "@/components/ui/safe-action";
import { runProspectAuditAction } from "@/lib/actions/sales";

export function ProspectAuditButton({ id, hasWebsite, hasResult, running }: { id: string; hasWebsite: boolean; hasResult: boolean; running: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      const res = await safeAction(() => runProspectAuditAction(id, hasWebsite));
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? null);
      router.refresh();
    });
  return (
    <div className="space-y-3">
      <Button type="button" onClick={run} disabled={pending || running} variant={hasResult ? "secondary" : "primary"}>
        {pending || running ? <Loader2 className="size-4 animate-spin" aria-hidden /> : hasResult ? <RotateCw className="size-4" aria-hidden /> : <ScanSearch className="size-4" aria-hidden />}
        {running ? "Checking the website… (1 to 3 minutes)" : !hasWebsite ? "Save as: no website" : hasResult ? "Check again" : "Check website and write audit"}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice && !running ? <Alert tone="success">{notice}</Alert> : null}
    </div>
  );
}
