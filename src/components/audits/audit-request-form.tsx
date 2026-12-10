"use client";

import { useActionState, useState } from "react";
import type { ActionResult } from "@/lib/validation/shared";
import { Alert } from "@/components/ui/alert";
import { Field, Input, Select } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { requestAuditAction } from "@/lib/actions/audits";

type BrandOption = { id: string; name: string; website_url: string | null };

export function AuditRequestForm({ brands, defaultBrandId }: { brands: BrandOption[]; defaultBrandId?: string }) {
  const initial = brands.find((b) => b.id === defaultBrandId);
  const [brandId, setBrandId] = useState(initial?.id ?? "");
  const [url, setUrl] = useState(initial?.website_url ?? "");
  const [state, action] = useActionState(async (prev: ActionResult | null, formData: FormData) => {
    const res = await requestAuditAction(prev, formData);
    if (res.ok) {
      setBrandId("");
      setUrl("");
    }
    return res;
  }, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={action} className="space-y-4" noValidate>
      {state && !state.ok ? <Alert tone="error">{state.error}</Alert> : null}
      {state?.ok ? <Alert tone="success">{state.message}</Alert> : null}
      <Field label="Brand" htmlFor="audit-brand" error={fe?.brand_id} required>
        <Select
          id="audit-brand"
          name="brand_id"
          value={brandId}
          onChange={(e) => {
            setBrandId(e.target.value);
            setUrl(brands.find((b) => b.id === e.target.value)?.website_url ?? "");
          }}
          required
          invalid={!!fe?.brand_id}
        >
          <option value="" disabled>
            Select a brand
          </option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Website URL" htmlFor="audit-url" error={fe?.website_url} hint="Filled from the brand profile. You can change it for this audit." required>
        <Input id="audit-url" name="website_url" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" required invalid={!!fe?.website_url} />
      </Field>
      <SubmitButton className="w-full" pendingText="Queuing…">
        Start audit job
      </SubmitButton>
    </form>
  );
}
