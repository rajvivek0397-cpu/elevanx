import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/ui/page-header";
import { RatesNote } from "@/components/pricing/rates-note";
import { FeeTablesForm } from "@/components/pricing/fee-tables-form";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getPricingSettings } from "@/lib/services/pricing";
import { formatDateTime } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Marketplace fee tables" };

export default async function FeeTablesPage() {
  const ws = await requireWorkspace();
  const { settings, saved, updatedAt } = await getPricingSettings(await createClient(), ws);
  return (
    <>
      <Link href="/pricing" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Pricing & market
      </Link>
      <PageHeader
        eyebrow="Pricing & market"
        title="Marketplace fee tables"
        description={
          saved && updatedAt
            ? `Your organization's rates, last saved ${formatDateTime(updatedAt)}. Every margin and recommended price uses them.`
            : "These are ElevanX's default (assumed) rates. Edit them to match the brand's seller accounts and save."
        }
      />
      <RatesNote settings={settings} />
      <FeeTablesForm initial={settings} saved={saved} canWrite={ws.canWrite} />
    </>
  );
}
