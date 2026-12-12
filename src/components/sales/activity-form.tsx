"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Select, Textarea } from "@/components/ui/field";
import { safeAction } from "@/components/ui/safe-action";
import { addActivityAction } from "@/lib/actions/sales";
import { ACTIVITY_KIND_LABELS, MANUAL_ACTIVITY_KINDS } from "@/lib/domain/sales";

/** Logs a note, call or meeting in the prospect's history. */
export function ActivityForm({ prospectId }: { prospectId: string }) {
  const router = useRouter();
  const [kind, setKind] = useState<(typeof MANUAL_ACTIVITY_KINDS)[number]>("note");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      const res = await safeAction(() => addActivityAction({ prospect_id: prospectId, kind, summary }));
      if (!res.ok) return setError(res.error);
      setSummary("");
      router.refresh();
    });
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Select aria-label="Type" className="w-32 shrink-0" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
          {MANUAL_ACTIVITY_KINDS.map((k) => (
            <option key={k} value={k}>
              {ACTIVITY_KIND_LABELS[k]}
            </option>
          ))}
        </Select>
        <Textarea aria-label="What happened" rows={2} maxLength={1000} placeholder="e.g. Spoke to the founder, call back after Diwali" value={summary} onChange={(e) => setSummary(e.target.value)} />
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button type="button" size="sm" variant="secondary" onClick={save} disabled={pending || !summary.trim()}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Plus className="size-4" aria-hidden />} Add to history
      </Button>
    </div>
  );
}
