import type { Metadata } from "next";
import Link from "next/link";
import { Building2, Camera, ImagePlus, ListChecks, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { UploadDataButton } from "@/components/uploads/upload-data-button";
import { PageHeader } from "@/components/ui/page-header";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listCreativeBrands } from "@/lib/services/creative-intelligence";
import { formatNumber } from "@/lib/domain/format";

export const metadata: Metadata = { title: "Creative intelligence" };

const STEPS = [
  { icon: ImagePlus, title: "Add product images", text: "Upload each SKU's listing images, or download them from the image links in the brand's SKU sheet." },
  { icon: ListChecks, title: "Rule checks", text: "Size, format, white background and how much of the frame the product fills are measured for Amazon and Flipkart." },
  { icon: Camera, title: "Missing angles", text: "Claude names each shot (front, back, lifestyle, infographic…) and ElevanX lists the angles the product still needs." },
  { icon: Sparkles, title: "Creative brief", text: "Claude writes what to fix and a shot list for your photographer or designer." },
];

export default async function CreativesPage() {
  const ws = await requireWorkspace();
  const brands = await listCreativeBrands(await createClient(), ws);

  return (
    <>
      <PageHeader
        eyebrow="AI agent"
        title="Creative intelligence"
        description="Checks product images against Amazon and Flipkart image rules, finds missing angles and writes a creative brief for each SKU."
        actions={<UploadDataButton agent="creatives" />}
      />

      <ol className="mb-8 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STEPS.map(({ icon: Icon, title, text }, i) => (
          <li key={title} className="relative rounded-2xl border border-line/80 bg-surface p-5 shadow-card">
            <div className="flex items-center justify-between">
              <span className="flex size-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <Icon className="size-4" aria-hidden />
              </span>
              <span className="font-display text-sm font-extrabold text-navy-900/15">0{i + 1}</span>
            </div>
            <p className="mt-4 font-display text-sm font-bold text-navy-900">{title}</p>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </li>
        ))}
      </ol>

      <Card>
        <CardHeader title="Choose a brand" description="Images are checked per SKU. The SKU list comes from the brand's products and its latest analysed SKU sheet." />
        {brands.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-6 py-3 font-medium">Brand</th>
                  <th scope="col" className="px-6 py-3 font-medium">SKUs with images</th>
                  <th scope="col" className="px-6 py-3 font-medium">Images</th>
                  <th scope="col" className="px-6 py-3 font-medium">Creative briefs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {brands.map((b) => (
                  <tr key={b.id} className="hover:bg-canvas/60">
                    <td className="px-6 py-3">
                      <Link href={`/creatives/${b.id}`} className="font-medium text-brand-600 hover:text-brand-700">
                        {b.name}
                      </Link>
                      <span className="block text-xs text-muted">{b.category}</span>
                    </td>
                    <td className="px-6 py-3 text-muted">{b.skus ? formatNumber(b.skus) : "None yet"}</td>
                    <td className="px-6 py-3 text-muted">{formatNumber(b.images)}</td>
                    <td className="px-6 py-3">{b.briefs ? <Badge tone="green">{formatNumber(b.briefs)} written</Badge> : <span className="text-muted">Not yet</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState icon={Building2} title="Add a brand first" description="Images are checked per brand and SKU." action={<ButtonLink href="/brands/new">New brand</ButtonLink>} />
        )}
      </Card>
    </>
  );
}
