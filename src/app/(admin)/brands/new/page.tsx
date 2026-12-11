import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { BrandForm } from "@/components/brands/brand-form";
import { createBrandAction } from "@/lib/actions/brands";
import { requireWorkspace } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Add brand" };

export default async function NewBrandPage() {
  const ws = await requireWorkspace();
  if (!ws.canWrite) redirect("/brands");
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Brands" title="Add brand" description="Register a new client brand to start onboarding." />
      <BrandForm action={createBrandAction} cancelHref="/brands" />
    </div>
  );
}
