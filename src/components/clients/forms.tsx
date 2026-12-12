"use client";

import { useActionState, useEffect, useRef } from "react";
import { Alert } from "@/components/ui/alert";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { safeAction } from "@/components/ui/safe-action";
import { ConfirmAction } from "./confirm-action";
import { APPROVAL_KINDS, SERVICES } from "@/lib/domain/client-portal";
import { cancelInviteAction, createApprovalAction, inviteClientAction, removeClientAction, saveSubscriptionAction, updateRequestAction, withdrawApprovalAction, deleteFileAction } from "@/lib/actions/client-admin";
import type { ActionResult } from "@/lib/validation/shared";

type FormAction = (prev: ActionResult | null, formData: FormData) => Promise<ActionResult>;

function useForm(action: FormAction, reset = true) {
  const [state, run] = useActionState((prev: ActionResult | null, fd: FormData) => safeAction(() => action(prev, fd)), null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (reset && state?.ok) ref.current?.reset();
  }, [state, reset]);
  return { state, run, ref, fe: state && !state.ok ? state.fieldErrors : undefined };
}

function Result({ state }: { state: ActionResult | null }) {
  if (!state) return null;
  return state.ok ? (state.message ? <Alert tone="success">{state.message}</Alert> : null) : <Alert tone="error">{state.error}</Alert>;
}

export function InviteForm({ brandId }: { brandId: string }) {
  const { state, run, ref, fe } = useForm(inviteClientAction);
  return (
    <form ref={ref} action={run} className="space-y-3">
      <input type="hidden" name="brand_id" value={brandId} />
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field label="Client's email" htmlFor="inv-email" error={fe?.email} required>
          <Input id="inv-email" name="email" type="email" required placeholder="founder@brand.in" />
        </Field>
        <Field label="Access" htmlFor="inv-role" error={fe?.role}>
          <Select id="inv-role" name="role" defaultValue="client_admin">
            <option value="client_admin">Full (upload, ask, approve)</option>
            <option value="client_viewer">View only</option>
          </Select>
        </Field>
      </div>
      <Result state={state} />
      <SubmitButton size="sm" pendingText="Inviting…">
        Invite
      </SubmitButton>
    </form>
  );
}

export function CancelInviteButton({ inviteId, brandId }: { inviteId: string; brandId: string }) {
  return <ConfirmAction label="Cancel invite" confirmLabel="Yes, cancel" run={() => cancelInviteAction({ inviteId, brandId })} />;
}

export function RemoveClientButton({ userId, brandId }: { userId: string; brandId: string }) {
  return <ConfirmAction label="Remove access" confirmLabel="Yes, remove" run={() => removeClientAction({ userId, brandId })} />;
}

export function DeleteFileButton({ fileId, brandId }: { fileId: string; brandId: string }) {
  return <ConfirmAction label="Delete" confirmLabel="Yes, delete" run={() => deleteFileAction({ fileId, brandId })} />;
}

export function WithdrawApprovalButton({ id, brandId }: { id: string; brandId: string }) {
  return <ConfirmAction label="Withdraw" confirmLabel="Yes, withdraw" run={() => withdrawApprovalAction({ id, brandId })} />;
}

export function ApprovalForm({ brandId, files }: { brandId: string; files: { id: string; file_name: string }[] }) {
  const { state, run, ref, fe } = useForm(createApprovalAction);
  return (
    <form ref={ref} action={run} className="space-y-3">
      <input type="hidden" name="brand_id" value={brandId} />
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <Field label="Title" htmlFor="ap-title" error={fe?.title} required>
          <Input id="ap-title" name="title" required minLength={3} maxLength={200} placeholder="e.g. New titles and bullets for 12 SKUs" />
        </Field>
        <Field label="Type" htmlFor="ap-kind" error={fe?.kind}>
          <Select id="ap-kind" name="kind" defaultValue="listing_content">
            {APPROVAL_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="What the client approves" htmlFor="ap-content" error={fe?.content} hint="Paste the text, or attach a document below (or both).">
        <Textarea id="ap-content" name="content" rows={6} maxLength={20000} />
      </Field>
      <Field label="Attach a document (optional)" htmlFor="ap-file" error={fe?.file_id} hint="Upload it under Documents first.">
        <Select id="ap-file" name="file_id" defaultValue="">
          <option value="">No document</option>
          {files.map((f) => (
            <option key={f.id} value={f.id}>
              {f.file_name}
            </option>
          ))}
        </Select>
      </Field>
      <Result state={state} />
      <SubmitButton size="sm" pendingText="Sending…">
        Send for approval
      </SubmitButton>
    </form>
  );
}

export function RequestReplyForm({ id, brandId, status, response }: { id: string; brandId: string; status: string; response: string | null }) {
  const { state, run, fe } = useForm(updateRequestAction, false);
  return (
    <form action={run} className="space-y-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="brand_id" value={brandId} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor={`rp-${id}`} className="sr-only">
          Reply
        </label>
        <Input id={`rp-${id}`} name="response" defaultValue={response ?? ""} maxLength={2000} placeholder="Reply to the client" invalid={!!fe?.response} />
        <label htmlFor={`rs-${id}`} className="sr-only">
          Status
        </label>
        <Select id={`rs-${id}`} name="status" defaultValue={status} className="sm:w-40">
          <option value="open">New</option>
          <option value="in_progress">In progress</option>
          <option value="done">Done</option>
          <option value="declined">Declined</option>
        </Select>
        <SubmitButton size="md" variant="secondary" pendingText="Saving…">
          Save
        </SubmitButton>
      </div>
      {state && !state.ok ? <p className="text-xs text-red-600">{state.error}</p> : state?.ok ? <p className="text-xs text-emerald-700">Saved.</p> : null}
    </form>
  );
}

type Plan = {
  plan_name: string;
  services: string[];
  monthly_fee: number;
  billing_cycle: string;
  status: string;
  started_on: string;
  renews_on: string | null;
  ai_budget_usd: number | null;
  notes: string | null;
} | null;

export function SubscriptionForm({ brandId, plan, canEdit }: { brandId: string; plan: Plan; canEdit: boolean }) {
  const { state, run, fe } = useForm(saveSubscriptionAction, false);
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form action={run} className="space-y-3">
      <input type="hidden" name="brand_id" value={brandId} />
      <fieldset disabled={!canEdit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Plan name" htmlFor="sb-name" error={fe?.plan_name} required>
            <Input id="sb-name" name="plan_name" required defaultValue={plan?.plan_name ?? ""} placeholder="e.g. Growth" />
          </Field>
          <Field label="Status" htmlFor="sb-status" error={fe?.status}>
            <Select id="sb-status" name="status" defaultValue={plan?.status ?? "active"}>
              <option value="trial">Trial</option>
              <option value="active">Active</option>
              <option value="paused">Paused</option>
              <option value="cancelled">Cancelled</option>
            </Select>
          </Field>
          <Field label="Fee per month (₹)" htmlFor="sb-fee" error={fe?.monthly_fee} required>
            <Input id="sb-fee" name="monthly_fee" type="number" min={0} step="1" required defaultValue={plan?.monthly_fee ?? 0} />
          </Field>
          <Field label="Billed" htmlFor="sb-cycle" error={fe?.billing_cycle}>
            <Select id="sb-cycle" name="billing_cycle" defaultValue={plan?.billing_cycle ?? "monthly"}>
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="yearly">Yearly</option>
            </Select>
          </Field>
          <Field label="Started on" htmlFor="sb-start" error={fe?.started_on} required>
            <Input id="sb-start" name="started_on" type="date" required defaultValue={plan?.started_on ?? today} />
          </Field>
          <Field label="Renews on" htmlFor="sb-renew" error={fe?.renews_on}>
            <Input id="sb-renew" name="renews_on" type="date" defaultValue={plan?.renews_on ?? ""} />
          </Field>
          <Field label="AI budget per month (US$)" htmlFor="sb-ai" error={fe?.ai_budget_usd} hint="Optional. The command centre flags brands over budget.">
            <Input id="sb-ai" name="ai_budget_usd" type="number" min={0} step="0.01" defaultValue={plan?.ai_budget_usd ?? ""} />
          </Field>
        </div>
        <fieldset>
          <legend className="text-sm font-semibold text-navy-800">Services included</legend>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {SERVICES.map((s) => (
              <label key={s.value} className="flex items-center gap-2 text-sm text-navy-800">
                <input type="checkbox" name="services" value={s.value} defaultChecked={plan?.services.includes(s.value) ?? false} className="size-4 accent-brand-600" />
                {s.label}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Notes" htmlFor="sb-notes" error={fe?.notes}>
          <Textarea id="sb-notes" name="notes" rows={2} maxLength={1000} defaultValue={plan?.notes ?? ""} />
        </Field>
      </fieldset>
      <Result state={state} />
      {canEdit ? (
        <SubmitButton size="sm" pendingText="Saving…">
          Save plan
        </SubmitButton>
      ) : (
        <p className="text-xs text-muted">Only owners and admins can change plans.</p>
      )}
    </form>
  );
}
