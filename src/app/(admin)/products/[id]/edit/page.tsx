import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { ProductForm } from "@/components/products/product-form";
import { updateProductAction } from "@/lib/actions/products";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listBrandOptions } from "@/lib/services/brands";
import { getProduct, listProductCategories } from "@/lib/services/products";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Edit product" };

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) notFound();
  const ws = await requireWorkspace();
  if (!ws.canWrite) redirect("/products");
  const supabase = await createClient();
  const [product, brands, categories] = await Promise.all([getProduct(supabase, ws, id), listBrandOptions(supabase, ws), listProductCategories(supabase)]);
  if (!product) notFound();

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Catalogue" title={`Edit ${product.sku}`} />
      <ProductForm action={updateProductAction.bind(null, product.id)} brands={brands} categories={categories} product={product} />
    </div>
  );
}
