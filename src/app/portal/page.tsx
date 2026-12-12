import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2, LogOut } from "lucide-react";
import { Logo } from "@/components/ui/logo";
import { Card } from "@/components/ui/card";
import { getClientBrands, getWorkspace, requireUser } from "@/lib/auth/session";
import { signOut } from "@/lib/actions/auth";

export const metadata: Metadata = { title: "Client portal" };

export default async function PortalHome() {
  const user = await requireUser();
  const brands = await getClientBrands();
  if (brands.length === 1) redirect(`/portal/${brands[0].id}`);
  const isStaff = Boolean(await getWorkspace());

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md">
        <Logo className="mb-8" />
        {brands.length ? (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Choose a brand</h1>
            <p className="mb-6 mt-1 text-sm text-muted">Your login can see these brands.</p>
            <Card>
              <ul className="divide-y divide-line">
                {brands.map((b) => (
                  <li key={b.id}>
                    <Link href={`/portal/${b.id}`} className="flex items-center gap-3 px-5 py-4 hover:bg-canvas/60">
                      <Building2 className="size-5 text-brand-600" aria-hidden />
                      <span>
                        <span className="block font-semibold text-navy-900">{b.name}</span>
                        <span className="text-xs text-muted">
                          {b.category} · managed by {b.agencyName}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          </>
        ) : (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">No brand linked yet</h1>
            <p className="mb-6 mt-2 text-sm text-muted">
              You&apos;re signed in as {user.email ?? "this account"}, but no brand has invited this email yet. Ask your ElevanX account manager to add it under the
              brand&apos;s client logins, then sign in again.
              {isStaff ? " (You are agency staff: the client portal is for brand logins.)" : ""}
            </p>
            {isStaff ? (
              <Link href="/dashboard" className="text-sm font-semibold text-brand-600">
                Go to the agency dashboard
              </Link>
            ) : null}
          </>
        )}
        <form action={signOut} className="mt-6">
          <button type="submit" className="inline-flex items-center gap-2 text-sm font-semibold text-muted hover:text-navy-900">
            <LogOut className="size-4" aria-hidden /> Sign out
          </button>
        </form>
      </div>
    </div>
  );
}
