import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { BrandForm } from "@/components/brands/brand-form";
import { updateBrandAction } from "@/lib/actions/brands";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrand } from "@/lib/services/brands";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Edit brand" };

export default async function EditBrandPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ws = await requireWorkspace();
  if (!ws.canWrite) redirect(`/brands/${id}`);
  const brand = await getBrand(await createClient(), ws, id);
  if (!brand) notFound();

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader eyebrow="Brands" title={`Edit ${brand.name}`} />
      <BrandForm action={updateBrandAction.bind(null, brand.id)} brand={brand} cancelHref={`/brands/${brand.id}`} />
    </div>
  );
}
