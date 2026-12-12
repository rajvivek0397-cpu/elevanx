"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { safeAction } from "@/components/ui/safe-action";
import { draftEmailsAction } from "@/lib/actions/sales";

const SENDER_KEY = "elevanx.sales.sender";

/** Asks Claude for the cold email and follow-ups. The sender is remembered in this browser. */
export function EmailDrafter({ prospectId, hasDrafts, hasAudit }: { prospectId: string; hasDrafts: boolean; hasAudit: boolean }) {
  const router = useRouter();
  const [values, setValues] = useState({ sender_name: "", sender_role: "", extra: "", follow_ups: "2" });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const set = (k: keyof typeof values) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value }));

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SENDER_KEY) ?? "null") as { sender_name?: string; sender_role?: string } | null;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads a browser-only value once
      if (saved) setValues((v) => ({ ...v, sender_name: saved.sender_name ?? "", sender_role: saved.sender_role ?? "" }));
    } catch {
      // Nothing saved yet.
    }
  }, []);

  const run = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      try {
        localStorage.setItem(SENDER_KEY, JSON.stringify({ sender_name: values.sender_name, sender_role: values.sender_role }));
      } catch {
        // Private browsing: not remembered.
      }
      const res = await safeAction(() => draftEmailsAction({ prospect_id: prospectId, ...values }));
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? null);
      router.refresh();
    });

  return (
    <div className="space-y-4">
      {!hasAudit ? <Alert>Tip: check the website and write the audit first, so Claude can mention what it found. You can also draft without it.</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name" htmlFor="ed-name" required>
          <Input id="ed-name" maxLength={80} value={values.sender_name} onChange={set("sender_name")} />
        </Field>
        <Field label="Your role (optional)" htmlFor="ed-role">
          <Input id="ed-role" maxLength={80} placeholder="e.g. Growth Partner" value={values.sender_role} onChange={set("sender_role")} />
        </Field>
        <Field label="Follow-ups" htmlFor="ed-fu">
          <Select id="ed-fu" value={values.follow_ups} onChange={set("follow_ups")}>
            <option value="0">First email only</option>
            <option value="1">First email + 1 follow-up</option>
            <option value="2">First email + 2 follow-ups</option>
            <option value="3">First email + 3 follow-ups</option>
          </Select>
        </Field>
        <Field label="Anything to mention (optional)" htmlFor="ed-extra" hint="e.g. we met at the Delhi trade fair; offer a free audit call">
          <Input id="ed-extra" maxLength={600} value={values.extra} onChange={set("extra")} />
        </Field>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <Button type="button" onClick={run} disabled={pending || values.sender_name.trim().length < 2} variant={hasDrafts ? "secondary" : "primary"}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
        {pending ? "Claude is writing… (up to a minute)" : hasDrafts ? "Write the drafts again" : "Draft the emails with Claude"}
      </Button>
    </div>
  );
}
