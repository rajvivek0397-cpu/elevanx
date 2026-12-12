"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { safeAction } from "@/components/ui/safe-action";
import { FILE_CATEGORIES, REQUEST_CATEGORIES } from "@/lib/domain/client-portal";
import type { ActionResult } from "@/lib/validation/shared";

type FormAction = (prev: ActionResult | null, formData: FormData) => Promise<ActionResult>;

function useResettingAction(action: FormAction) {
  const [state, run] = useActionState((prev: ActionResult | null, fd: FormData) => safeAction(() => action(prev, fd)), null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return { state, run, ref, fe: state && !state.ok ? state.fieldErrors : undefined };
}

function Result({ state }: { state: ActionResult | null }) {
  if (!state) return null;
  return state.ok ? (state.message ? <Alert tone="success">{state.message}</Alert> : null) : <Alert tone="error">{state.error}</Alert>;
}

/** Upload a document into a brand's folder. Used by the client portal and the agency. */
export function UploadForm({ action, brandId, submitLabel = "Upload" }: { action: FormAction; brandId: string; submitLabel?: string }) {
  const { state, run, ref, fe } = useResettingAction(action);
  return (
    <form ref={ref} action={run} className="space-y-4">
      <input type="hidden" name="brand_id" value={brandId} />
      <Field label="File" htmlFor="up-file" hint="Excel, CSV, PDF, images or Word files, up to 20 MB." required>
        <Input id="up-file" name="file" type="file" required className="py-2" />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What is it?" htmlFor="up-category" error={fe?.category}>
          <Select id="up-category" name="category" defaultValue="other">
            {FILE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Note (optional)" htmlFor="up-note" error={fe?.note}>
          <Input id="up-note" name="note" maxLength={500} placeholder="e.g. November Amazon sales report" />
        </Field>
      </div>
      <Result state={state} />
      <SubmitButton pendingText="Uploading…">{submitLabel}</SubmitButton>
    </form>
  );
}

export function RequestForm({ action, brandId }: { action: FormAction; brandId: string }) {
  const { state, run, ref, fe } = useResettingAction(action);
  return (
    <form ref={ref} action={run} className="space-y-4">
      <input type="hidden" name="brand_id" value={brandId} />
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <Field label="What do you need?" htmlFor="rq-title" error={fe?.title} required>
          <Input id="rq-title" name="title" required minLength={3} maxLength={200} placeholder="e.g. Update the price of SKU ST-001 on Flipkart" />
        </Field>
        <Field label="Area" htmlFor="rq-category" error={fe?.category}>
          <Select id="rq-category" name="category" defaultValue="other">
            {REQUEST_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="Details (optional)" htmlFor="rq-details" error={fe?.details}>
        <Textarea id="rq-details" name="details" rows={4} maxLength={4000} />
      </Field>
      <Result state={state} />
      <SubmitButton pendingText="Sending…">Send request</SubmitButton>
    </form>
  );
}

export function DecisionForm({ action, brandId, approvalId }: { action: FormAction; brandId: string; approvalId: string }) {
  const [state, run] = useActionState((prev: ActionResult | null, fd: FormData) => safeAction(() => action(prev, fd)), null);
  const [changes, setChanges] = useState(false);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  if (state?.ok) return <Alert tone="success">{state.message}</Alert>;
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="brand_id" value={brandId} />
      <input type="hidden" name="id" value={approvalId} />
      <input type="hidden" name="decision" value={changes ? "changes_requested" : "approved"} />
      {changes ? (
        <Field label="What should change?" htmlFor={`cm-${approvalId}`} error={fe?.comment} required>
          <Textarea id={`cm-${approvalId}`} name="comment" rows={3} required minLength={3} maxLength={2000} />
        </Field>
      ) : (
        <Field label="Comment (optional)" htmlFor={`cm-${approvalId}`} error={fe?.comment}>
          <Input id={`cm-${approvalId}`} name="comment" maxLength={2000} />
        </Field>
      )}
      {state && !state.ok ? <Alert tone="error">{state.error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        {changes ? (
          <>
            <SubmitButton variant="secondary" pendingText="Sending…">
              Send back for changes
            </SubmitButton>
            <button type="button" className="text-sm font-semibold text-muted hover:text-navy-900" onClick={() => setChanges(false)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <SubmitButton pendingText="Saving…">Approve</SubmitButton>
            <button type="button" className="rounded-full px-4 text-sm font-semibold text-navy-800 ring-1 ring-line hover:bg-canvas" onClick={() => setChanges(true)}>
              Ask for changes
            </button>
          </>
        )}
      </div>
    </form>
  );
}

/** The client's answer to a request ElevanX raised, such as missing product details. */
export function AnswerForm({ action, brandId, requestId }: { action: FormAction; brandId: string; requestId: string }) {
  const [state, run] = useActionState((prev: ActionResult | null, fd: FormData) => safeAction(() => action(prev, fd)), null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  if (state?.ok) return <Alert tone="success">{state.message}</Alert>;
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="brand_id" value={brandId} />
      <input type="hidden" name="id" value={requestId} />
      <Field label="Your answer" htmlFor={`an-${requestId}`} hint="One line per SKU is easiest, e.g. SKU-001: 250 ml, made in India." error={fe?.answer} required>
        <Textarea id={`an-${requestId}`} name="answer" rows={5} required minLength={2} maxLength={4000} />
      </Field>
      {state && !state.ok ? <Alert tone="error">{state.error}</Alert> : null}
      <SubmitButton pendingText="Sending…">Send answer</SubmitButton>
    </form>
  );
}
