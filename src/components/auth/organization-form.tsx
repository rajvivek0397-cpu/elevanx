"use client";

import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field, Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import { createOrganization } from "@/lib/actions/auth";

export function OrganizationForm() {
  const [state, action] = useActionState(createOrganization, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form action={action} className="space-y-4">
      {state && !state.ok ? <Alert tone="error">{state.error}</Alert> : null}
      <Field label="Workspace name" htmlFor="name" error={fe?.name} hint="For example, ElevanX Operations." required>
        <Input id="name" name="name" required minLength={2} maxLength={120} invalid={!!fe?.name} />
      </Field>
      <SubmitButton className="w-full" pendingText="Creating…">
        Create workspace
      </SubmitButton>
    </form>
  );
}
