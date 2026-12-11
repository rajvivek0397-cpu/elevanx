import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Building2 } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { CsvImporter } from "@/components/products/csv-importer";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listBrandOptions } from "@/lib/services/brands";

export const metadata: Metadata = { title: "Upload product CSV" };

export default async function ImportProductsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ws = await requireWorkspace();
  if (!ws.canWrite) redirect("/products");
  const brands = await listBrandOptions(await createClient(), ws);

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/products" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Product catalogue
      </Link>
      <PageHeader
        eyebrow="Catalogue"
        title="Upload product CSV"
        description="Every row is checked before import. Duplicate SKUs, in the file or already in the brand's catalogue, are skipped."
      />
      {brands.length ? (
        <CsvImporter brands={brands} defaultBrandId={typeof sp.brand === "string" ? sp.brand : undefined} />
      ) : (
        <Card>
          <EmptyState icon={Building2} title="Add a brand first" description="Products are imported into a brand's catalogue." action={<ButtonLink href="/brands/new">Add brand</ButtonLink>} />
        </Card>
      )}
    </div>
  );
}
