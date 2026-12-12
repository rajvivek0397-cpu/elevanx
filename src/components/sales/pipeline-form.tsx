"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { safeAction } from "@/components/ui/safe-action";
import { updatePipelineAction } from "@/lib/actions/sales";
import { SALES_STAGE_LABELS, SALES_STAGES, type SalesStage } from "@/lib/domain/sales";

/** Stage and next follow-up date for one prospect. */
export function PipelineForm({ id, stage, nextFollowUpOn }: { id: string; stage: SalesStage; nextFollowUpOn: string | null }) {
  const router = useRouter();
  const [values, setValues] = useState({ stage, next_follow_up_on: nextFollowUpOn ?? "" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      const res = await safeAction(() => updatePipelineAction({ id, ...values }));
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? "Saved.");
      router.refresh();
    });
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Stage" htmlFor="pl-stage">
          <Select id="pl-stage" value={values.stage} onChange={(e) => setValues((v) => ({ ...v, stage: e.target.value as SalesStage }))}>
            {SALES_STAGES.map((s) => (
              <option key={s} value={s}>
                {SALES_STAGE_LABELS[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Next follow-up" htmlFor="pl-due" hint="Set automatically when you mark an email as sent. Change it any time.">
          <Input id="pl-due" type="date" value={values.next_follow_up_on} onChange={(e) => setValues((v) => ({ ...v, next_follow_up_on: e.target.value }))} />
        </Field>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <Button type="button" variant="secondary" onClick={save} disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} Update pipeline
      </Button>
    </div>
  );
}
