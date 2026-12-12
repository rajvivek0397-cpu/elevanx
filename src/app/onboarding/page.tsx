import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/ui/logo";
import { OrganizationForm } from "@/components/auth/organization-form";
import { getClientBrands, getWorkspace, requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Set up workspace" };

export default async function OnboardingPage() {
  await requireUser();
  if (await getWorkspace()) redirect("/dashboard");
  // Invited brand users get the client portal, not a workspace of their own.
  if ((await getClientBrands()).length) redirect("/portal");

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md">
        <Logo className="mb-8" />
        <h1 className="text-2xl font-semibold tracking-tight">Set up your workspace</h1>
        <p className="mb-6 mt-1 text-sm text-muted">
          Your workspace holds your brands, catalogues and audits. Only its members can see its data.
        </p>
        <OrganizationForm />
        <p className="mt-6 text-xs text-muted">
          Are you a brand whose account manager invited you? Then don&apos;t create a workspace: make sure you signed up with the email they invited and confirmed it, then
          sign out and sign in again to open your brand portal.
        </p>
      </div>
    </div>
  );
}
