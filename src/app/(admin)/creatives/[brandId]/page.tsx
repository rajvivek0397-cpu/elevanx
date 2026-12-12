import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, ImageOff } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { CreativeImageUploader } from "@/components/creatives/image-uploader";
import { VerdictBadge } from "@/components/creatives/verdict";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrandCreatives } from "@/lib/services/creative-intelligence";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { formatDateTime, formatNumber } from "@/lib/domain/format";
import { RULE_SOURCES, skuParam } from "@/lib/domain/creative-intelligence";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Creative intelligence" };
// Uploads run as Server Actions on this page, and Claude reviews each image as it is saved.
export const maxDuration = 300;

export default async function BrandCreativesPage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getBrandCreatives(await createClient(), ws, brandId);
  if (!data) notFound();
  const { brand, skus, totals } = data;
  const claude = isClaudeConfigured();

  return (
    <>
      <Link href="/creatives" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Creative intelligence
      </Link>

      <PageHeader eyebrow="Creative intelligence" title={brand.name} description={`${brand.category} · product images checked against Amazon.in and Flipkart image rules`}>
        <HeroStats
          items={[
            { label: "SKUs with images", value: `${formatNumber(totals.withImages)} / ${formatNumber(totals.skus)}` },
            { label: "Images", value: formatNumber(totals.images) },
            { label: "Main images failing", value: `${formatNumber(totals.mainFails.amazon)} Amazon · ${formatNumber(totals.mainFails.flipkart)} Flipkart` },
            { label: "Required angles missing", value: formatNumber(totals.missingAngles) },
          ]}
        />
      </PageHeader>

      {!claude ? (
        <Alert tone="info" className="mb-6">
          Claude is not set up (ANTHROPIC_API_KEY is empty), so only the measured checks run: size, format, white background and fill. Set the shot type of each image by hand to
          see missing angles.
        </Alert>
      ) : null}

      <Card className="mb-6">
        <CardHeader title="Add product images" description="Use the final listing images. The original files are not kept: ElevanX keeps what it measured, a preview and a smaller copy for Claude." />
        <CardBody>
          <CreativeImageUploader brandId={brand.id} skus={skus.map((s) => ({ sku: s.sku, name: s.name }))} claude={claude} />
        </CardBody>
      </Card>

      <Card className="mb-6">
        <CardHeader title="SKUs" description="Open a SKU to see each image's checks, the missing angles and its creative brief." />
        {skus.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Main image</th>
                  <th scope="col" className="px-4 py-3 font-medium">SKU</th>
                  <th scope="col" className="px-4 py-3 font-medium">Images</th>
                  <th scope="col" className="px-4 py-3 font-medium">Main image</th>
                  <th scope="col" className="px-4 py-3 font-medium">Missing angles</th>
                  <th scope="col" className="px-4 py-3 font-medium">Brief</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {skus.map((s) => {
                  const required = s.angles.missing.filter((m) => m.importance === "required");
                  return (
                    <tr key={s.sku} className="align-top hover:bg-canvas/60">
                      <td className="px-4 py-3">
                        {s.mainThumbnail ? (
                          // eslint-disable-next-line @next/next/no-img-element -- a stored data: URL preview
                          <img src={s.mainThumbnail} alt={`Main image of ${s.sku}`} className="size-14 rounded-lg border border-line bg-white object-contain" />
                        ) : (
                          <span className="flex size-14 items-center justify-center rounded-lg border border-dashed border-line text-muted">
                            <ImageOff className="size-4" aria-hidden />
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <Link href={`/creatives/${brand.id}/${skuParam(s.sku)}`} className="font-medium text-brand-600 hover:text-brand-700">
                          {s.sku}
                        </Link>
                        {s.name ? <span className="block max-w-xs text-xs text-muted">{s.name}</span> : null}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {formatNumber(s.summary.images)}
                        {s.summary.images && s.summary.reviewed < s.summary.images ? <span className="block text-xs">{s.summary.images - s.summary.reviewed} not reviewed</span> : null}
                        {!s.summary.images && s.imageLinks ? <span className="block text-xs">{s.imageLinks} links in SKU sheet</span> : null}
                      </td>
                      <td className="space-y-1 px-4 py-3">
                        {s.summary.images ? (
                          <>
                            <VerdictBadge verdict={s.summary.verdict.amazon.main} prefix="Amazon" />
                            <br />
                            <VerdictBadge verdict={s.summary.verdict.flipkart.main} prefix="Flipkart" />
                          </>
                        ) : (
                          <span className="text-muted">No images</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted">
                        {!s.summary.images ? "—" : s.angles.classified === 0 ? "Shot types not known yet" : required.length ? required.map((m) => m.label).join(", ") : <Badge tone="green">All required angles</Badge>}
                      </td>
                      <td className="px-4 py-3">{s.briefAt ? <Badge tone="green">{formatDateTime(s.briefAt)}</Badge> : <span className="text-muted">Not yet</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <CardBody>
            <p className="text-sm text-muted">This brand has no products yet. Add products or analyse a SKU sheet in Product intelligence, or type a SKU when you upload images above.</p>
          </CardBody>
        )}
      </Card>

      <p className="text-xs text-muted">
        Rules used: Amazon.in and Flipkart image requirements from their public seller guides, December 2026. Marketplaces change them from time to time, so check before relying on a
        borderline result:{" "}
        {RULE_SOURCES.map((r, i) => (
          <span key={r.url}>
            {i ? " · " : ""}
            <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-brand-600 hover:text-brand-700">
              {r.label} <ExternalLink className="size-3" aria-hidden />
            </a>
          </span>
        ))}
      </p>
    </>
  );
}
