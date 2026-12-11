import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Building2 } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { ProductForm } from "@/components/products/product-form";
import { createProductAction } from "@/lib/actions/products";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listBrandOptions } from "@/lib/services/brands";
import { listProductCategories } from "@/lib/services/products";

export const metadata: Metadata = { title: "Add product" };

export default async function NewProductPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ws = await requireWorkspace();
  if (!ws.canWrite) redirect("/products");
  const supabase = await createClient();
  const [brands, categories] = await Promise.all([listBrandOptions(supabase, ws), listProductCategories(supabase)]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Catalogue" title="Add product" />
      {brands.length ? (
        <ProductForm action={createProductAction} brands={brands} categories={categories} defaultBrandId={typeof sp.brand === "string" ? sp.brand : undefined} />
      ) : (
        <Card>
          <EmptyState icon={Building2} title="Add a brand first" description="Products belong to a brand." action={<ButtonLink href="/brands/new">Add brand</ButtonLink>} />
        </Card>
      )}
    </div>
  );
}
