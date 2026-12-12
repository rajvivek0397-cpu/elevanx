import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, Info, Upload } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { HeroStats, PageHeader } from "@/components/ui/page-header";
import { ResearchBriefForm } from "@/components/research/brief-form";
import { ResearchUploader } from "@/components/research/research-uploader";
import { DeleteResearchUploadButton } from "@/components/research/delete-upload-button";
import { MarketResearchButton } from "@/components/research/report-button";
import { requireWorkspace } from "@/lib/auth/session";
import { createClient } from "@/lib/supabase/server";
import { getBrandResearch } from "@/lib/services/market-research";
import { isClaudeConfigured } from "@/lib/ai/claude";
import { formatDateTime, formatNumber } from "@/lib/domain/format";
import { RESEARCH_UPLOAD_KIND_LABELS, researchMarketplaceLabel } from "@/lib/domain/market-research";
import type { MarketResearchReport } from "@/lib/ai/market-research";
import { uuidSchema } from "@/lib/validation/shared";

export const metadata: Metadata = { title: "Market research" };
// Writing the research runs as a Server Action on this page: web research plus the report can take a few minutes.
export const maxDuration = 300;

type Basis = MarketResearchReport["landscape"][number]["basis"];
const BASIS: Record<Basis, { label: string; tone: BadgeTone }> = {
  data: { label: "Your data", tone: "green" },
  web: { label: "Web source", tone: "blue" },
  estimate: { label: "AI estimate", tone: "amber" },
};
const LEVEL: Record<string, BadgeTone> = { high: "green", crowded: "red", medium: "blue", moderate: "blue", low: "amber", open: "green", unclear: "neutral" };
const OPPORTUNITY: Record<MarketResearchReport["opportunities"][number]["type"], string> = {
  price_gap: "Price gap",
  quality_gap: "Quality gap",
  underserved_keyword: "Underserved search",
  new_marketplace: "New marketplace",
  product_gap: "Product gap",
  positioning: "Positioning",
  content: "Listing content",
  other: "Opportunity",
};

const rupees = (v: number | null) => (v === null ? "—" : `₹${Math.round(v).toLocaleString("en-IN")}`);
const n = (v: number | null) => (v === null ? "—" : formatNumber(Math.round(v)));
const th = "px-3 py-3 font-medium";
const thr = `${th} text-right`;
const td = "px-3 py-3 text-right tabular-nums";

function Basis({ basis, ids }: { basis: Basis; ids: number[] }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 align-middle">
      <Badge tone={BASIS[basis].tone}>{BASIS[basis].label}</Badge>
      {ids.map((id) => (
        <a key={id} href={`#source-${id}`} className="text-xs font-semibold text-brand-600 hover:text-brand-700">
          [{id}]
        </a>
      ))}
    </span>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="text-sm font-semibold text-navy-900">{title}</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-navy-800">
        {items.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </div>
  );
}

export default async function BrandResearchPage({ params }: { params: Promise<{ brandId: string }> }) {
  const { brandId } = await params;
  if (!uuidSchema.safeParse(brandId).success) notFound();
  const ws = await requireWorkspace();
  const data = await getBrandResearch(await createClient(), ws, brandId);
  if (!data) notFound();
  const { brand, brief, briefSaved, uploads, analysis, report } = data;
  const { landscape, competitors, keywords, keywordTotals, pricePosition, ownPrices, coverage } = analysis;

  return (
    <>
      <Link href="/research" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy-900">
        <ArrowLeft className="size-4" aria-hidden /> Market research
      </Link>

      <PageHeader
        eyebrow="Market research"
        title={brand.name}
        description={`${brand.category}${brief.focus ? ` · ${brief.focus}` : ""} · ${brief.target_marketplaces.map(researchMarketplaceLabel).join(", ")}`}
        actions={
          ws.canWrite ? (
            <ButtonLink href="#upload">
              <Upload className="size-4" aria-hidden /> Upload data
            </ButtonLink>
          ) : null
        }
      >
        <HeroStats
          items={[
            { label: "Competitor listings", value: formatNumber(coverage.listings + coverage.pricingPrices) },
            { label: "Competitors", value: formatNumber(competitors.length) },
            { label: "Search terms", value: formatNumber(keywordTotals.terms) },
            { label: "Our median price", value: ownPrices ? rupees(ownPrices.median) : "—" },
          ]}
        />
      </PageHeader>

      {!briefSaved ? (
        <Alert tone="info" className="mb-6">
          Start with the research brief below: pick the target marketplaces and describe the product focus, then save it. Files are optional; without them, turn on web research
          so Claude has something to go on.
        </Alert>
      ) : null}

      <Card className="mb-6">
        <CardHeader
          title="Market research"
          description="Claude reads the brief, the numbers below and (if switched on) the web. Every point says where it comes from: your data, a numbered web source, or an AI estimate to double-check."
          action={report ? <Badge tone={report.stale ? "amber" : "green"}>{report.stale ? "Brief or data changed since this report" : `Written ${formatDateTime(report.updatedAt)}`}</Badge> : null}
        />
        <CardBody className="space-y-6">
          {report ? (
            <>
              <div>
                <p className="font-display text-lg font-bold text-navy-900">{report.content.headline}</p>
                <p className="mt-2 flex flex-wrap gap-2">
                  <Badge tone={LEVEL[report.content.demand]}>Demand: {report.content.demand}</Badge>
                  <Badge tone={LEVEL[report.content.competition]}>Competition: {report.content.competition}</Badge>
                  <Badge tone={report.webResearch ? "blue" : "neutral"}>{report.webResearch ? `Web research · ${report.sources.length} sources` : "No web research"}</Badge>
                </p>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-navy-900">Category landscape</h3>
                <ul className="mt-2 space-y-2 text-sm text-navy-800">
                  {report.content.landscape.map((p, i) => (
                    <li key={i} className="flex flex-wrap items-start gap-2">
                      <span className="min-w-0 flex-1">{p.point}</span>
                      <Basis basis={p.basis} ids={p.source_ids} />
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-sm text-navy-800">
                  <span className="font-semibold">Price positioning: </span>
                  {report.content.price_positioning}
                </p>
              </div>

              {report.content.competitors.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">Competitor shortlist</h3>
                  <div className="mt-2 grid gap-3 md:grid-cols-2">
                    {report.content.competitors.map((c) => (
                      <div key={c.name} className="rounded-xl border border-line p-4 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-navy-900">{c.name}</p>
                          <Basis basis={c.basis} ids={c.source_ids} />
                        </div>
                        <p className="text-xs text-muted">{c.marketplaces.join(", ")}</p>
                        <p className="mt-2 text-navy-800">{c.why_it_matters}</p>
                        <p className="mt-1 text-navy-800">
                          <span className="font-medium">Strength:</span> {c.strength}
                        </p>
                        <p className="mt-1 text-navy-800">
                          <span className="font-medium">Gap to use:</span> {c.gap}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {report.content.opportunities.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">Opportunity notes</h3>
                  <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                    {report.content.opportunities.map((o, i) => (
                      <li key={`${o.title}-${i}`} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                        <Badge tone={o.priority === "high" ? "green" : o.priority === "medium" ? "blue" : "neutral"}>{o.priority} priority</Badge>
                        <div className="min-w-0 flex-1">
                          <span className="font-medium text-navy-900">{o.title}</span>{" "}
                          <span className="text-xs text-muted">
                            · {OPPORTUNITY[o.type]} · {o.marketplace}
                          </span>
                          <p className="text-navy-800">{o.note}</p>
                        </div>
                        <Basis basis={o.basis} ids={o.source_ids} />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {report.content.keywords_to_target.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">Search terms to target</h3>
                  <p className="mt-2 flex flex-wrap gap-2">
                    {report.content.keywords_to_target.map((k) => (
                      <Badge key={k}>{k}</Badge>
                    ))}
                  </p>
                </div>
              ) : null}

              <div className="grid gap-6 md:grid-cols-2">
                <List title="Risks" items={report.content.risks} />
                <List title="To make this research stronger" items={report.content.data_gaps} />
              </div>

              {report.sources.length ? (
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">Web sources</h3>
                  <ol className="mt-2 space-y-1 text-sm">
                    {report.sources.map((s) => (
                      <li key={s.id} id={`source-${s.id}`} className="flex gap-2">
                        <span className="text-muted">[{s.id}]</span>
                        <a href={s.url} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex min-w-0 items-center gap-1 break-all text-brand-600 hover:text-brand-700">
                          {s.title} <ExternalLink className="size-3 shrink-0" aria-hidden />
                        </a>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
              <p className="text-xs text-muted">
                Written by {report.model ?? "Claude"}. Points marked AI estimate are Claude&apos;s general knowledge, not checked against data or a source: verify them before acting.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted">No research yet. Save the brief, add any files you have, then write the research.</p>
          )}
          {ws.canWrite ? (
            isClaudeConfigured() ? (
              briefSaved ? (
                <MarketResearchButton brandId={brand.id} hasReport={Boolean(report)} stale={report?.stale ?? false} web={brief.web_research} />
              ) : null
            ) : (
              <p className="text-sm text-amber-700">AI research is off: add ANTHROPIC_API_KEY on the server. The numbers and tables below still work.</p>
            )
          ) : null}
        </CardBody>
      </Card>

      {analysis.notes.length ? (
        <Alert tone="info" className="mb-6">
          <span className="inline-flex items-center gap-1 font-semibold">
            <Info className="size-4" aria-hidden /> To get more out of this page
          </span>
          <ul className="mt-1 list-disc pl-5">
            {analysis.notes.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </Alert>
      ) : null}

      {landscape.length ? (
        <Card className="mb-6">
          <CardHeader title="Landscape by marketplace" description="From the uploaded competitor listings and the Pricing agent's competitor prices. Worked out by plain code." />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className={th}>Marketplace</th>
                  <th scope="col" className={thr}>Listings</th>
                  <th scope="col" className={thr}>Price range</th>
                  <th scope="col" className={thr}>Median price</th>
                  <th scope="col" className={thr}>Our position</th>
                  <th scope="col" className={thr}>Avg discount</th>
                  <th scope="col" className={thr}>Median rating</th>
                  <th scope="col" className={thr}>Median reviews</th>
                  <th scope="col" className={thr}>Top 3 share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {landscape.map((l) => {
                  const pos = pricePosition.find((p) => p.marketplace === l.marketplace);
                  return (
                    <tr key={l.marketplace}>
                      <td className="px-3 py-3 font-medium text-navy-900">{researchMarketplaceLabel(l.marketplace)}</td>
                      <td className={td}>{n(l.listings)}</td>
                      <td className={td}>
                        {l.priceBand ? `${rupees(l.priceBand.min)} – ${rupees(l.priceBand.max)}` : "—"}
                        {l.priceBand ? <span className="block text-xs text-muted">middle half {rupees(l.priceBand.p25)} – {rupees(l.priceBand.p75)}</span> : null}
                      </td>
                      <td className={td}>{rupees(l.priceBand?.median ?? null)}</td>
                      <td className={td}>{pos ? `${pos.gapPct > 0 ? "+" : ""}${pos.gapPct}% (${pos.position === "in_line" ? "in line" : pos.position})` : "—"}</td>
                      <td className={td}>{l.avgDiscountPct === null ? "—" : `${l.avgDiscountPct}%`}</td>
                      <td className={td}>
                        {l.medianRating ?? "—"}
                        {l.listingsUnder4Stars ? <span className="block text-xs text-muted">{l.listingsUnder4Stars} under 4★</span> : null}
                      </td>
                      <td className={td}>{n(l.medianReviews)}</td>
                      <td className={td}>{l.top3SharePct === null ? "—" : `${l.top3SharePct}%`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      {competitors.length ? (
        <Card className="mb-6">
          <CardHeader title="Competitors in your data" description="Biggest first: estimated monthly revenue (from the export), then reviews, then best seller rank." />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className={th}>Brand</th>
                  <th scope="col" className={thr}>Listings</th>
                  <th scope="col" className={thr}>Median price</th>
                  <th scope="col" className={thr}>Rating</th>
                  <th scope="col" className={thr}>Reviews</th>
                  <th scope="col" className={thr}>Best rank</th>
                  <th scope="col" className={thr}>Est. revenue / month</th>
                  <th scope="col" className={th}>From</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {competitors.slice(0, 30).map((c) => (
                  <tr key={c.name} className="align-top">
                    <td className="px-3 py-3">
                      <span className="font-medium text-navy-900">{c.name}</span>
                      <span className="block text-xs text-muted">{c.marketplaces.map(researchMarketplaceLabel).join(", ") || "—"}</span>
                    </td>
                    <td className={td}>{n(c.listings)}</td>
                    <td className={td}>{rupees(c.medianPrice)}</td>
                    <td className={td}>{c.avgRating ?? "—"}</td>
                    <td className={td}>{n(c.reviews || null)}</td>
                    <td className={td}>{n(c.bestRank)}</td>
                    <td className={td}>
                      {rupees(c.monthlyRevenue)}
                      {c.revenueSharePct !== null ? <span className="block text-xs text-muted">{c.revenueSharePct}% of the listings</span> : null}
                    </td>
                    <td className="px-3 py-3 text-xs text-muted">{c.sources.join(", ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {competitors.length > 30 ? <p className="border-t border-line px-6 py-3 text-xs text-muted">and {competitors.length - 30} more.</p> : null}
        </Card>
      ) : null}

      {keywords.length ? (
        <Card className="mb-6">
          <CardHeader
            title="Search demand"
            description={`${formatNumber(keywordTotals.terms)} search terms${keywordTotals.totalVolume !== null ? `, ${formatNumber(keywordTotals.totalVolume)} searches a month across the ${formatNumber(keywordTotals.withVolume)} with a volume` : ""}. ${keywordTotals.branded} name a brand.`}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className={th}>Search term</th>
                  <th scope="col" className={thr}>Searches / month</th>
                  <th scope="col" className={thr}>Search rank</th>
                  <th scope="col" className={thr}>Impressions</th>
                  <th scope="col" className={thr}>Clicks</th>
                  <th scope="col" className={thr}>Purchases</th>
                  <th scope="col" className={thr}>Competing products</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {keywords.slice(0, 50).map((k) => (
                  <tr key={`${k.marketplace}-${k.keyword}`}>
                    <td className="px-3 py-3">
                      <span className="font-medium text-navy-900">{k.keyword}</span>
                      <span className="block text-xs text-muted">
                        {researchMarketplaceLabel(k.marketplace)} · {k.source}
                        {k.branded ? " · names a brand" : ""}
                      </span>
                    </td>
                    <td className={td}>{n(k.searchVolume)}</td>
                    <td className={td}>{n(k.searchRank)}</td>
                    <td className={td}>{n(k.impressions)}</td>
                    <td className={td}>{n(k.clicks)}</td>
                    <td className={td}>{n(k.purchases)}</td>
                    <td className={td}>{n(k.competingProducts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {keywords.length > 50 ? <p className="border-t border-line px-6 py-3 text-xs text-muted">and {keywords.length - 50} more.</p> : null}
        </Card>
      ) : null}

      {ws.canWrite ? (
        <Card className="mb-6">
          <CardHeader title="Research brief" description="What to research and where. Saved per brand; change it any time and rewrite the research." />
          <CardBody>
            <ResearchBriefForm brandId={brand.id} category={brand.category} brief={brief} />
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Competitor and search term files" description="Optional, but they turn AI estimates into real numbers. A new file adds to the earlier ones; remove a file to replace it." />
        <CardBody className="space-y-6">
          {uploads.length ? (
            <ul className="divide-y divide-line text-sm">
              {uploads.map((u) => (
                <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <span>
                    <span className="break-all font-medium text-navy-900">{u.file_name}</span>
                    <span className="block text-xs text-muted">
                      {RESEARCH_UPLOAD_KIND_LABELS[u.kind]} · {researchMarketplaceLabel(u.marketplace)} · {formatNumber(u.row_count)} lines · {formatDateTime(u.created_at)}
                    </span>
                  </span>
                  {ws.canWrite ? <DeleteResearchUploadButton id={u.id} fileName={u.file_name} /> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted">No files yet.</p>
          )}
          {ws.canWrite ? (
            <div id="upload" className="scroll-mt-6 border-t border-line pt-6">
              <ResearchUploader brandId={brand.id} marketplaces={brief.target_marketplaces} />
            </div>
          ) : null}
        </CardBody>
      </Card>
    </>
  );
}
