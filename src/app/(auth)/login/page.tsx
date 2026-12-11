import type { Metadata } from "next";
import { CredentialsForm } from "@/components/auth/credentials-form";
import { signIn } from "@/lib/actions/auth";
import { safeNextPath } from "@/lib/validation/auth";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : undefined);
  const notice = sp.error === "confirm" ? "That confirmation link is invalid or has expired. Please sign in or sign up again." : undefined;

  return (
    <>
      <h2 className="font-display text-3xl font-extrabold tracking-tight">Sign in</h2>
      <p className="mb-6 mt-1 text-sm text-muted">Welcome back. Sign in to the ElevanX admin portal.</p>
      <CredentialsForm mode="login" action={signIn} next={next} notice={notice} />
    </>
  );
}
