import type { Metadata } from "next";
import { CredentialsForm } from "@/components/auth/credentials-form";
import { signUp } from "@/lib/actions/auth";

export const metadata: Metadata = { title: "Create account" };

export default function SignupPage() {
  return (
    <>
      <h2 className="font-display text-3xl font-extrabold tracking-tight">Create your account</h2>
      <p className="mb-6 mt-1 text-sm text-muted">For ElevanX team members. You&apos;ll set up your workspace next.</p>
      <CredentialsForm mode="signup" action={signUp} />
    </>
  );
}
