"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save, UserPlus } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { safeAction } from "@/components/ui/safe-action";
import { createProspectAction, updateProspectAction } from "@/lib/actions/sales";

export type ProspectValues = {
  company_name: string;
  website_url: string;
  category: string;
  city: string;
  contact_name: string;
  contact_role: string;
  contact_email: string;
  contact_phone: string;
  notes: string;
};

const EMPTY: ProspectValues = {
  company_name: "",
  website_url: "",
  category: "",
  city: "",
  contact_name: "",
  contact_role: "",
  contact_email: "",
  contact_phone: "",
  notes: "",
};

/** Adds a prospect by hand, or edits one when `id` is given. */
export function ProspectForm({ id, initial }: { id?: string; initial?: Partial<ProspectValues> }) {
  const router = useRouter();
  const [values, setValues] = useState<ProspectValues>({ ...EMPTY, ...initial });
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [pending, start] = useTransition();
  const set = (k: keyof ProspectValues) => (e: { target: { value: string } }) => setValues((v) => ({ ...v, [k]: e.target.value }));

  const save = () =>
    start(async () => {
      setError(null);
      setNotice(null);
      setFieldErrors({});
      const res = await safeAction(() => (id ? updateProspectAction({ id, ...values }) : createProspectAction(values)));
      if (!res.ok) {
        setError(res.error);
        setFieldErrors(res.fieldErrors ?? {});
        return;
      }
      if (!id && res.data && "id" in res.data) {
        router.push(`/sales/${res.data.id}`);
        return;
      }
      setNotice(res.message ?? "Saved.");
      router.refresh();
    });

  const p = id ? "pe" : "pn";
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Brand or company" htmlFor={`${p}-name`} required error={fieldErrors.company_name}>
          <Input id={`${p}-name`} maxLength={120} value={values.company_name} onChange={set("company_name")} invalid={Boolean(fieldErrors.company_name)} />
        </Field>
        <Field label="Website" htmlFor={`${p}-web`} hint="Leave empty if they have none." error={fieldErrors.website_url}>
          <Input id={`${p}-web`} placeholder="brand.in" maxLength={300} value={values.website_url} onChange={set("website_url")} invalid={Boolean(fieldErrors.website_url)} />
        </Field>
        <Field label="What they sell" htmlFor={`${p}-cat`} error={fieldErrors.category}>
          <Input id={`${p}-cat`} placeholder="e.g. steel kitchenware" maxLength={80} value={values.category} onChange={set("category")} />
        </Field>
        <Field label="City" htmlFor={`${p}-city`} error={fieldErrors.city}>
          <Input id={`${p}-city`} maxLength={80} value={values.city} onChange={set("city")} />
        </Field>
        <Field label="Contact person" htmlFor={`${p}-cn`} error={fieldErrors.contact_name}>
          <Input id={`${p}-cn`} maxLength={120} value={values.contact_name} onChange={set("contact_name")} />
        </Field>
        <Field label="Their role" htmlFor={`${p}-cr`} error={fieldErrors.contact_role}>
          <Input id={`${p}-cr`} placeholder="e.g. Founder" maxLength={120} value={values.contact_role} onChange={set("contact_role")} />
        </Field>
        <Field label="Email" htmlFor={`${p}-ce`} error={fieldErrors.contact_email}>
          <Input id={`${p}-ce`} type="email" maxLength={254} value={values.contact_email} onChange={set("contact_email")} invalid={Boolean(fieldErrors.contact_email)} />
        </Field>
        <Field label="Phone" htmlFor={`${p}-cp`} error={fieldErrors.contact_phone}>
          <Input id={`${p}-cp`} maxLength={30} value={values.contact_phone} onChange={set("contact_phone")} />
        </Field>
      </div>
      <Field label="Notes" htmlFor={`${p}-notes`} hint="Where you met them, who referred them, anything Claude should know for the email." error={fieldErrors.notes}>
        <Textarea id={`${p}-notes`} rows={3} maxLength={4000} value={values.notes} onChange={set("notes")} />
      </Field>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}
      <Button type="button" onClick={save} disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : id ? <Save className="size-4" aria-hidden /> : <UserPlus className="size-4" aria-hidden />}
        {id ? "Save details" : "Add prospect"}
      </Button>
    </div>
  );
}
