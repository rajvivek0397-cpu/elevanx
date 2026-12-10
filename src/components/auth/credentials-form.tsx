"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Alert } from "@/components/ui/alert";
import { Field, Input } from "@/components/ui/field";
import { SubmitButton } from "@/components/ui/submit-button";
import type { ActionResult } from "@/lib/validation/shared";

type Mode = "login" | "signup";

export function CredentialsForm({
  mode,
  action,
  next,
  notice,
}: {
  mode: Mode;
  action: (prev: ActionResult | null, formData: FormData) => Promise<ActionResult>;
  next?: string;
  notice?: string;
}) {
  const [state, formAction] = useActionState(action, null);
  const fe = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <form action={formAction} className="space-y-4" noValidate>
      {notice ? <Alert tone="error">{notice}</Alert> : null}
      {state && !state.ok ? <Alert tone="error">{state.error}</Alert> : null}
      {state?.ok && state.message ? <Alert tone="success">{state.message}</Alert> : null}
      {next ? <input type="hidden" name="next" value={next} /> : null}

      <Field label="Work email" htmlFor="email" error={fe?.email} required>
        <Input id="email" name="email" type="email" autoComplete="email" required invalid={!!fe?.email} />
      </Field>
      <Field
        label="Password"
        htmlFor="password"
        error={fe?.password}
        hint={mode === "signup" ? "At least 8 characters." : undefined}
        required
      >
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          required
          minLength={8}
          invalid={!!fe?.password}
        />
      </Field>

      <SubmitButton className="w-full" pendingText={mode === "login" ? "Signing in…" : "Creating account…"}>
        {mode === "login" ? "Sign in" : "Create account"}
      </SubmitButton>

      <p className="text-center text-sm text-muted">
        {mode === "login" ? (
          <>
            New to ElevanX?{" "}
            <Link href="/signup" className="font-medium text-brand-600 hover:text-brand-700">
              Create an account
            </Link>
          </>
        ) : (
          <>
            Already have an account?{" "}
            <Link href="/login" className="font-medium text-brand-600 hover:text-brand-700">
              Sign in
            </Link>
          </>
        )}
      </p>
    </form>
  );
}
