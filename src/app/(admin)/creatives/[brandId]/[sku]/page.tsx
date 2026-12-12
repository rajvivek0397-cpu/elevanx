import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CheckCircle2, Circle } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { CreativeImageUploader } from "@/components/creatives/image-uploader";
import { CreativeBriefButton, ImageControls, ImportLinksButton, ReviewImagesButton } from "@/components/creatives/sku-actions";
import { VerdictBadge } from "@/components/creatives/verdict";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getSkuCreatives } from "@/lib/services/creative-intelligence";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { formatDateTime } from "@/lib/domain/format";
import {
  CREATIVE_MARKETPLACE_LABELS,
  CREATIVE_MARKETPLACES,
  IMAGE_COUNT_TARGET,
  MAX_IMAGES_PER_SKU,
  PROFILE_LABELS,
  SHOT_TYPE_LABELS,
  cleanSku,
} from "@/lib/domain/creative-intelligence";
import type { CreativeBrief } from "@/lib/ai/creative-intelligence";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Creative intelligence" };
// Uploads, image reviews and the brief run as Server Actions on this page.
export const maxDuration = 300;

const PRIORITY: Record<string, BadgeTone> = { high: "red", medium: "amber", low: "neutral" };
const MAIN_VERDICT: Record<CreativeBrief["main_image"]["verdict"], { label: string; tone: BadgeTone }> = {
  keep: { label: "Keep", tone: "green" },
  fix: { label: "Needs editing", tone: "amber" },
  reshoot: { label: "Reshoot", tone: "red" },
  missing: { label: "Missing", tone: "red" },
};
const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const marketplaceNames = (ms: string[]) => ms.map((m) => CREATIVE_MARKETPLACE_LABELS[m as "amazon"] ?? m).join(", ");

export default async function SkuCreativesPage({ params }: { params: Promise<{ brandId: string; sku: string }> }) {
  const { brandId, sku: rawSku } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  let sku: string;
  try {
    sku = cleanSku(decodeURIComponent(rawSku));
  } catch {
    notFound();
  }
  if (!sku) notFound();
  const ws = await requireWorkspace();
  const data = await getSkuCreatives(await createClient(), ws, brandId, sku);
  if (!data) notFound();
  const { brand, product, images, angles, duplicates, brief } = data;
  const claude = isClaudeConfigured();
  const unreviewed = images.filter((i) => !i.facts.vision).length;
  const linksLeft = product ? product.imageLinks.filter((u) => !images.some((i) => i.row.source_url === u)).length : 0;

  return (
    <>
      <Link href={`/creatives/${brand.id}`} className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> {brand.name}
      </Link>

      <PageHeader
        eyebrow={`Creative intelligence · ${brand.name}`}
        title={data.sku}
        description={`${product?.name ?? "Not in the catalogue or SKU sheet"}${product?.category ? ` · ${product.category}` : ""} · checked as ${PROFILE_LABELS[angles.profile].toLowerCase()}`}
      />

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Image count" description="How many images this SKU has against what each marketplace wants." />
          <CardBody className="space-y-2 text-sm">
            {CREATIVE_MARKETPLACES.map((m) => (
              <p key={m} className="flex flex-wrap items-center gap-2">
                <Badge tone={angles.count[m] === "ok" ? "green" : angles.count[m] === "low" ? "amber" : "red"}>
                  {CREATIVE_MARKETPLACE_LABELS[m]}: {images.length} image{images.length === 1 ? "" : "s"}
                </Badge>
                <span className="text-muted">{IMAGE_COUNT_TARGET[m].note}</span>
              </p>
            ))}
            {duplicates.length ? <Alert tone="error">The same file is used more than once (image {duplicates.join(", ")}). Replace the duplicates with new angles.</Alert> : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Angles"
            description={angles.unclassified ? `${angles.unclassified} image${angles.unclassified === 1 ? " has" : "s have"} no shot type yet: ${claude ? "ask Claude to review them, or " : ""}set it under the image.` : "What this kind of product needs, and which images cover it."}
          />
          <CardBody>
            <ul className="space-y-2 text-sm">
              {angles.coverage.map((c) => (
                <li key={c.need.key} className="flex items-start gap-2">
                  {c.positions.length ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden /> : <Circle className="mt-0.5 size-4 shrink-0 text-red-500" aria-hidden />}
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-navy-900">{c.need.label}</span>{" "}
                    <Badge tone={c.need.importance === "required" ? (c.positions.length ? "green" : "red") : c.positions.length ? "green" : "neutral"}>
                      {c.positions.length ? `Image ${c.positions.join(", ")}` : c.need.importance === "required" ? "Missing" : "Recommended"}
                    </Badge>
                    {!c.positions.length ? <span className="block text-xs text-muted">{c.need.why}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>

      <Card className="mb-6">
        <CardHeader
          title="Images"
          description="Image 1 is the main image. Measured checks come from the pixels; AI checks are what Claude saw in the image."
          action={claude && images.length ? <ReviewImagesButton brandId={brand.id} sku={data.sku} all={!unreviewed} /> : null}
        />
        <CardBody className="space-y-6">
          {images.length ? (
            <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {images.map(({ row, facts, checks }) => (
                <li key={row.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-4">
                  <div className="flex gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a stored data: URL preview */}
                    <img src={row.thumbnail} alt={`Image ${row.position} of ${data.sku}`} className="size-28 shrink-0 rounded-lg border border-line bg-white object-contain" />
                    <div className="min-w-0 space-y-1 text-xs text-muted">
                      <p className="font-display text-sm font-bold text-navy-900">
                        Image {row.position}
                        {row.position === 1 ? " · Main" : ""}
                      </p>
                      <p className="break-all">{row.file_name}</p>
                      <p>
                        {row.width} × {row.height} px · {row.format.toUpperCase()} · {kb(row.file_bytes)}
                      </p>
                      <p>
                        White edge {pct(facts.measured.edgePureWhite)} · Fill {pct(facts.measured.fill)}
                      </p>
                      {facts.shot_type ? <p className="text-navy-800">{SHOT_TYPE_LABELS[facts.shot_type]}</p> : null}
                    </div>
                  </div>
                  {facts.vision ? <p className="text-sm text-navy-800">{facts.vision.description}</p> : null}
                  {row.vision_error ? <p className="text-xs text-red-700">Claude&apos;s review failed: {row.vision_error}</p> : null}
                  {CREATIVE_MARKETPLACES.map((m) => (
                    <div key={m} className="space-y-1">
                      <VerdictBadge verdict={checks[m].verdict} prefix={CREATIVE_MARKETPLACE_LABELS[m]} />
                      {checks[m].issues.length ? (
                        <ul className="space-y-1 pl-1 text-xs">
                          {checks[m].issues.map((i) => (
                            <li key={i.code}>
                              <span className={i.severity === "fail" ? "font-semibold text-red-700" : "font-semibold text-amber-800"}>{i.severity === "fail" ? "Fail" : "Warning"}:</span> {i.message}{" "}
                              <span className="text-muted">
                                Fix: {i.fix} ({i.basis === "ai" ? "AI check" : "measured"})
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  ))}
                  {!facts.vision ? <p className="text-xs text-muted">Not reviewed by Claude yet: text, watermarks, props and quality are not checked.</p> : null}
                  {facts.vision?.notes ? <p className="text-xs text-navy-800">Tip: {facts.vision.notes}</p> : null}
                  <div className="mt-auto border-t border-line pt-3">
                    <ImageControls id={row.id} shotType={facts.shot_type} shotTypeBy={row.shot_type_by} isMain={row.position === 1} fileName={row.file_name} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No images yet. Upload them below{product?.imageLinks.length ? ", or download them from the SKU sheet's image links" : ""}.</p>
          )}

          {images.length < MAX_IMAGES_PER_SKU ? (
            <div className="space-y-4 border-t border-line pt-6">
              <h3 className="text-sm font-semibold text-navy-900">Add images to {data.sku}</h3>
              {linksLeft ? <ImportLinksButton brandId={brand.id} sku={data.sku} links={linksLeft} /> : null}
              <CreativeImageUploader brandId={brand.id} skus={[]} fixedSku={data.sku} claude={claude} />
            </div>
          ) : null}
        </CardBody>
      </Card>

      <Card className="mb-6">
        <CardHeader
          title="Creative brief"
          description="What to fix and what to shoot next, for your photographer or designer. Claude uses only facts from the product details for on-image text."
          action={brief ? <Badge tone={brief.stale ? "amber" : "green"}>{brief.stale ? "Images changed since this brief" : `Written ${formatDateTime(brief.updatedAt)}`}</Badge> : null}
        />
        <CardBody className="space-y-6">
          {brief ? (
            <>
              <p className="font-display text-lg font-bold text-navy-900">{brief.content.summary}</p>
              <div className="flex flex-wrap items-start gap-2 text-sm">
                <Badge tone={MAIN_VERDICT[brief.content.main_image.verdict].tone}>Main image: {MAIN_VERDICT[brief.content.main_image.verdict].label}</Badge>
                <span className="min-w-0 flex-1 text-navy-800">{brief.content.main_image.advice}</span>
              </div>

              {brief.content.fixes.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">Fix these images</h3>
                  <ul className="mt-2 space-y-2 text-sm text-navy-800">
                    {brief.content.fixes.map((f, i) => (
                      <li key={i}>
                        <span className="font-semibold">Image {f.image_position}</span> ({f.effort === "edit" ? "edit" : "reshoot"}, {marketplaceNames(f.marketplaces)}): {f.problem} <span className="text-muted">→ {f.fix}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div>
                <h3 className="text-sm font-semibold text-navy-900">Shot list</h3>
                <ol className="mt-2 space-y-3">
                  {brief.content.shot_list.map((s, i) => (
                    <li key={i} className="rounded-xl border border-line bg-canvas/50 p-4 text-sm">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-navy-900">
                          {i + 1}. {s.title}
                        </span>
                        <Badge tone={PRIORITY[s.priority]}>{s.priority} priority</Badge>
                        <Badge tone="blue">{SHOT_TYPE_LABELS[s.shot_type]}</Badge>
                        <span className="text-xs text-muted">For {marketplaceNames(s.marketplaces)}</span>
                      </p>
                      <p className="mt-1 text-navy-800">{s.purpose}</p>
                      <p className="mt-1 text-muted">
                        <span className="font-medium text-navy-800">How:</span> {s.setup}
                      </p>
                      {s.on_image_text.length ? (
                        <p className="mt-1 text-muted">
                          <span className="font-medium text-navy-800">Text on the image:</span> {s.on_image_text.join(" · ")}
                        </p>
                      ) : null}
                      <p className="mt-1 text-xs text-muted">Covers: {s.covers}</p>
                    </li>
                  ))}
                </ol>
              </div>

              {brief.content.image_order.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">Final image order</h3>
                  <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-navy-800">
                    {brief.content.image_order.map((o, i) => (
                      <li key={i}>{o}</li>
                    ))}
                  </ol>
                </div>
              ) : null}

              {brief.content.notes_for_designer.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">Notes for the designer</h3>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-navy-800">
                    {brief.content.notes_for_designer.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <p className="text-xs text-muted">Written by {brief.model ?? "Claude"}. Check claims and numbers against the product before printing them on an image.</p>
            </>
          ) : (
            <p className="text-sm text-muted">
              {images.length
                ? unreviewed && claude
                  ? "Tip: let Claude review the images first, so the brief knows which angles you already have."
                  : "Ready to write the brief."
                : "No images yet: the brief will be a full shot list for a new photo shoot."}
            </p>
          )}
          {claude ? (
            <CreativeBriefButton brandId={brand.id} sku={data.sku} hasBrief={Boolean(brief)} stale={brief?.stale ?? false} />
          ) : (
            <Alert tone="info">The creative brief needs Claude: set ANTHROPIC_API_KEY on the server.</Alert>
          )}
        </CardBody>
      </Card>
    </>
  );
}
