"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { BRAND_CATEGORIES, COUNTRIES, ONBOARDING_STATUSES } from "@/lib/domain/constants";
import type { ActionResult } from "@/lib/validation/shared";
import type { Tables } from "@/types/database";

type Action = (prev: ActionResult<{ id: string }> | null, formData: FormData) => Promise<ActionResult<{ id: string }>>;

export function BrandForm({ action, brand, cancelHref }: { action: Action; brand?: Tables<"brands">; cancelHref: string }) {
  const [state, formAction] = useActionState(action, null);
  const router = useRouter();
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  useEffect(() => {
    if (state?.ok && state.data?.id) router.push(`/brands/${state.data.id}`);
  }, [state, router]);

  return (
    <form action={formAction} className="space-y-6" noValidate>
      {state && !state.ok ? <Alert tone="error">{state.error}</Alert> : null}

      <Card>
        <CardHeader title="Brand details" />
        <CardBody className="grid gap-5 sm:grid-cols-2">
          <Field label="Brand name" htmlFor="name" error={fe?.name} required>
            <Input id="name" name="name" defaultValue={brand?.name} required maxLength={120} invalid={!!fe?.name} />
          </Field>
          <Field label="Website URL" htmlFor="website_url" error={fe?.website_url} hint="e.g. https://brand.in">
            <Input id="website_url" name="website_url" type="url" inputMode="url" defaultValue={brand?.website_url ?? ""} placeholder="https://" invalid={!!fe?.website_url} />
          </Field>
          <Field label="Category" htmlFor="category" error={fe?.category} required>
            <Select id="category" name="category" defaultValue={brand?.category ?? ""} required invalid={!!fe?.category}>
              <option value="" disabled>
                Select a category
              </option>
              {BRAND_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Country" htmlFor="country" error={fe?.country} required>
            <Select id="country" name="country" defaultValue={brand?.country ?? "IN"} required invalid={!!fe?.country}>
              {COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Onboarding status" htmlFor="onboarding_status" error={fe?.onboarding_status}>
            <Select id="onboarding_status" name="onboarding_status" defaultValue={brand?.onboarding_status ?? "not_started"}>
              {ONBOARDING_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Contact information" description="Main point of contact at the brand." />
        <CardBody className="grid gap-5 sm:grid-cols-3">
          <Field label="Contact name" htmlFor="contact_name" error={fe?.contact_name}>
            <Input id="contact_name" name="contact_name" autoComplete="off" defaultValue={brand?.contact_name ?? ""} maxLength={120} invalid={!!fe?.contact_name} />
          </Field>
          <Field label="Email" htmlFor="contact_email" error={fe?.contact_email}>
            <Input id="contact_email" name="contact_email" type="email" autoComplete="off" defaultValue={brand?.contact_email ?? ""} invalid={!!fe?.contact_email} />
          </Field>
          <Field label="Phone" htmlFor="contact_phone" error={fe?.contact_phone}>
            <Input id="contact_phone" name="contact_phone" type="tel" autoComplete="off" defaultValue={brand?.contact_phone ?? ""} placeholder="+91" invalid={!!fe?.contact_phone} />
          </Field>
          <Field label="Notes" htmlFor="notes" error={fe?.notes} className="sm:col-span-3">
            <Textarea id="notes" name="notes" rows={3} maxLength={2000} defaultValue={brand?.notes ?? ""} invalid={!!fe?.notes} />
          </Field>
        </CardBody>
      </Card>

      <div className="flex justify-end gap-2">
        <ButtonLink href={cancelHref} variant="secondary">
          Cancel
        </ButtonLink>
        <SubmitButton pendingText="Saving…">{brand ? "Save changes" : "Add brand"}</SubmitButton>
      </div>
    </form>
  );
}
