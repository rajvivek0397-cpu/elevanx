"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2, Mail, Save, SkipForward } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { safeAction } from "@/components/ui/safe-action";
import { markEmailSentAction, skipEmailAction, updateEmailAction } from "@/lib/actions/sales";
import { followUpLabel } from "@/lib/domain/sales";
import type { ActionResult } from "@/lib/validation/shared";

export type EmailCardData = {
  id: string;
  step: number;
  subject: string;
  body: string;
  status: "draft" | "sent" | "skipped";
  wait_days: number;
  due_on: string | null;
  sent_on: string | null;
};

/** One email of the sequence: edit, copy or open it in an email app, then mark it as sent. */
export function EmailCard({ email, to, today, canWrite }: { email: EmailCardData; to: string | null; today: string; canWrite: boolean }) {
  const router = useRouter();
  const [subject, setSubject] = useState(email.subject);
  const [body, setBody] = useState(email.body);
  const [waitDays, setWaitDays] = useState(String(email.wait_days));
  const [sentOn, setSentOn] = useState(today);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const draft = email.status === "draft";
  const changed = subject !== email.subject || body !== email.body || waitDays !== String(email.wait_days);
  const due = draft ? followUpLabel(email.due_on, today) : null;
  const title = email.step === 1 ? "First email" : `Follow-up ${email.step - 1}`;

  const act = (call: () => Promise<ActionResult>) =>
    start(async () => {
      setError(null);
      setNotice(null);
      const res = await safeAction(call);
      if (!res.ok) return setError(res.error);
      setNotice(res.message ?? null);
      router.refresh();
    });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Couldn't copy. Select the text and copy it by hand.");
    }
  };

  const mailto = `mailto:${to ? encodeURIComponent(to) : ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <div className="space-y-3 rounded-2xl border border-line p-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-display text-sm font-bold text-navy-900">{title}</p>
        {email.status === "sent" ? <Badge tone="green">Sent {email.sent_on}</Badge> : email.status === "skipped" ? <Badge>Skipped</Badge> : <Badge tone="blue">Draft</Badge>}
        {due ? <Badge tone={due.tone}>{due.text}</Badge> : null}
        {draft && email.step > 1 && !email.due_on ? <span className="text-xs text-muted">Due {email.wait_days} days after the email before is sent</span> : null}
      </div>

      {draft && canWrite ? (
        <>
          <Field label="Subject" htmlFor={`em-s-${email.id}`}>
            <Input id={`em-s-${email.id}`} maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} />
          </Field>
          <Field label="Email" htmlFor={`em-b-${email.id}`}>
            <Textarea id={`em-b-${email.id}`} rows={Math.min(16, Math.max(6, body.split("\n").length + 1))} maxLength={6000} value={body} onChange={(e) => setBody(e.target.value)} />
          </Field>
          {email.step > 1 ? (
            <Field label="Wait (days after the email before)" htmlFor={`em-w-${email.id}`} className="max-w-xs">
              <Input id={`em-w-${email.id}`} type="number" min={0} max={60} value={waitDays} onChange={(e) => setWaitDays(e.target.value)} />
            </Field>
          ) : null}
        </>
      ) : (
        <div className="space-y-2 text-sm">
          <p className="font-semibold text-navy-900">{email.subject}</p>
          <p className="whitespace-pre-wrap text-navy-800">{email.body}</p>
        </div>
      )}

      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      {draft ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={copy}>
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {copied ? "Copied" : "Copy"}
          </Button>
          <a href={mailto} className={buttonClass("secondary", "sm")}>
            <Mail className="size-4" aria-hidden /> Open in email app
          </a>
          {canWrite && changed ? (
            <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => act(() => updateEmailAction({ id: email.id, subject, body, wait_days: waitDays }))}>
              <Save className="size-4" aria-hidden /> Save changes
            </Button>
          ) : null}
          {canWrite ? (
            <>
              <span className="ml-auto flex flex-wrap items-center gap-2">
                <label htmlFor={`em-d-${email.id}`} className="text-xs text-muted">
                  Sent on
                </label>
                <Input id={`em-d-${email.id}`} type="date" className="h-8 w-40" value={sentOn} max={today} onChange={(e) => setSentOn(e.target.value)} />
                <Button
                  type="button"
                  size="sm"
                  disabled={pending || changed}
                  title={changed ? "Save your changes first" : undefined}
                  onClick={() => act(() => markEmailSentAction({ id: email.id, sent_on: sentOn }))}
                >
                  {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Check className="size-4" aria-hidden />} I sent it
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => act(() => skipEmailAction(email.id))}>
                  <SkipForward className="size-4" aria-hidden /> Skip
                </Button>
              </span>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
