import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Building2 } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { SheetUploader } from "@/components/intelligence/sheet-uploader";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listBrandOptions } from "@/lib/services/brands";

export const metadata: Metadata = { title: "New product analysis" };

export default async function NewIntelligencePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const ws = await requireWorkspace();
  if (!ws.canWrite) redirect("/intelligence");
  const brands = await listBrandOptions(await createClient(), ws);

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/intelligence" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Product intelligence
      </Link>
      <PageHeader
        eyebrow="Product intelligence"
        title="Analyse a SKU sheet"
        description="Nothing is added to the product catalogue. The sheet is checked and the results are saved as an analysis for the brand."
      />
      {brands.length ? (
        <SheetUploader brands={brands} defaultBrandId={typeof sp.brand === "string" ? sp.brand : undefined} />
      ) : (
        <Card>
          <EmptyState icon={Building2} title="Add a brand first" description="Each analysis belongs to a brand." action={<ButtonLink href="/brands/new">Add brand</ButtonLink>} />
        </Card>
      )}
    </div>
  );
}
