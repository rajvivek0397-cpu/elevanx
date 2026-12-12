import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import { createHash } from "node:crypto";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import type { ProductDetails } from "@/lib/domain/product-intelligence";
import {
  checkListing,
  listingFactsFor,
  normaliseContent,
  attributesFromFacts,
  missingDetailsFor,
  missingDetailsText,
  missingDetailsToCsv,
  type CatalogueRow,
  type ContentWarning,
  type ListingContent,
  type ListingStatus,
  type ProductFacts,
} from "@/lib/domain/listing-content";
import type { GenerateListingsInput, SaveListingInput } from "@/lib/validation/listing-content";
import type { SkuInsight } from "@/lib/ai/product-intelligence";
import { describeClaudeError, isClaudeConfigured } from "@/lib/ai/claude";
import { PROMPT_VERSION, writeListingsBatch } from "@/lib/ai/listing-content";
import { ServiceError, toServiceError } from "./errors";
import { uploadBrandFile } from "./client-collab";

const hashFacts = (facts: ProductFacts) => createHash("sha256").update(JSON.stringify({ v: PROMPT_VERSION, f: facts })).digest("hex");

type ItemRow = { id: string; line: number; sku: string; name: string; readiness: number; attributes: Json; ai: Json | null };

const factsOf = (item: Pick<ItemRow, "attributes" | "ai">, brandName: string) =>
  listingFactsFor(item.attributes as unknown as Omit<ProductDetails, "unparsed">, brandName, item.ai as unknown as SkuInsight | null);

async function getRun(supabase: ServerSupabase, ws: Workspace, runId: string) {
  const { data, error } = await supabase
    .from("product_intelligence_runs")
    .select("id, brand_id, file_name, sku_count, status, created_at, brands ( id, name, category )")
    .eq("organization_id", ws.organization.id)
    .eq("id", runId)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the analysis");
  return data;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

/** Product analyses with how many SKUs have content written and approved. */
export async function listListingRuns(supabase: ServerSupabase, ws: Workspace) {
  const [runs, content] = await Promise.all([
    supabase
      .from("product_intelligence_runs")
      .select("id, brand_id, file_name, sku_count, created_at, brands ( name )")
      .eq("organization_id", ws.organization.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("listing_content").select("run_id, status").eq("organization_id", ws.organization.id).limit(10000),
  ]);
  if (runs.error) throw toServiceError(runs.error, "load product analyses");
  if (content.error) throw toServiceError(content.error, "load listing content");
  const counts = new Map<string, { written: number; approved: number }>();
  for (const c of content.data) {
    const n = counts.get(c.run_id) ?? { written: 0, approved: 0 };
    n.written += 1;
    if (c.status === "approved") n.approved += 1;
    counts.set(c.run_id, n);
  }
  return runs.data.map((r) => ({ ...r, ...(counts.get(r.id) ?? { written: 0, approved: 0 }) }));
}

export type ListingRow = {
  itemId: string;
  line: number;
  sku: string;
  name: string;
  readiness: number;
  status: ListingStatus;
  title: string | null;
  warnings: number;
  reused: boolean;
  edited: boolean;
};

/** One analysis with every SKU and the state of its listing content. */
export async function getListingRun(supabase: ServerSupabase, ws: Workspace, runId: string) {
  const run = await getRun(supabase, ws, runId);
  if (!run) return null;
  const brandName = run.brands?.name ?? "";

  const [items, content] = await Promise.all([
    supabase
      .from("product_intelligence_items")
      .select("id, line, sku, name, readiness, attributes, ai")
      .eq("organization_id", ws.organization.id)
      .eq("run_id", runId)
      .order("line")
      .limit(1000),
    supabase
      .from("listing_content")
      .select("item_id, status, content, reused, edited")
      .eq("organization_id", ws.organization.id)
      .eq("run_id", runId)
      .limit(1000),
  ]);
  if (items.error) throw toServiceError(items.error, "load the analysed products");
  if (content.error) throw toServiceError(content.error, "load listing content");
  const byItem = new Map(content.data.map((c) => [c.item_id, c]));

  const rows: ListingRow[] = items.data.map((i) => {
    const c = byItem.get(i.id);
    const listing = c ? normaliseContent(c.content as unknown as ListingContent) : null;
    return {
      itemId: i.id,
      line: i.line,
      sku: i.sku,
      name: i.name,
      readiness: i.readiness,
      status: c?.status ?? "none",
      title: listing?.amazon_title || null,
      warnings: listing ? checkListing(listing, factsOf(i, brandName)).length : 0,
      reused: c?.reused ?? false,
      edited: c?.edited ?? false,
    };
  });
  return { run, rows };
}

/** One SKU's facts and content for the review page, with neighbours for next/previous. */
export async function getListingForItem(supabase: ServerSupabase, ws: Workspace, runId: string, itemId: string) {
  const run = await getRun(supabase, ws, runId);
  if (!run) return null;
  const brandName = run.brands?.name ?? "";

  const [item, listing, order] = await Promise.all([
    supabase
      .from("product_intelligence_items")
      .select("id, line, sku, name, readiness, attributes, ai")
      .eq("organization_id", ws.organization.id)
      .eq("run_id", runId)
      .eq("id", itemId)
      .maybeSingle(),
    supabase
      .from("listing_content")
      .select("id, status, content, ai_content, ai_model, reused, edited, approved_at, updated_at")
      .eq("organization_id", ws.organization.id)
      .eq("item_id", itemId)
      .maybeSingle(),
    supabase.from("product_intelligence_items").select("id").eq("organization_id", ws.organization.id).eq("run_id", runId).order("line").limit(1000),
  ]);
  if (item.error) throw toServiceError(item.error, "load the product");
  if (listing.error) throw toServiceError(listing.error, "load the listing");
  if (order.error) throw toServiceError(order.error, "load the product list");
  if (!item.data) return null;

  const facts = factsOf(item.data, brandName);
  const ids = order.data.map((o) => o.id);
  const at = ids.indexOf(itemId);
  const content = listing.data ? normaliseContent(listing.data.content as unknown as ListingContent) : null;
  return {
    run,
    item: item.data,
    facts,
    listing: listing.data
      ? {
          ...listing.data,
          content: content!,
          ai_content: normaliseContent(listing.data.ai_content as unknown as ListingContent),
          warnings: checkListing(content!, facts) as ContentWarning[],
        }
      : null,
    position: { index: at + 1, total: ids.length, prev: at > 0 ? ids[at - 1] : null, next: at >= 0 && at < ids.length - 1 ? ids[at + 1] : null },
  };
}

/**
 * Every SKU of an analysis with its listing content and the details still
 * missing, in sheet order. Used for the marketplace exports and for asking
 * the brand for missing details.
 */
export async function getCatalogue(supabase: ServerSupabase, ws: Workspace, runId: string) {
  const run = await getRun(supabase, ws, runId);
  if (!run) return null;
  const brandName = run.brands?.name ?? "";
  const [items, content] = await Promise.all([
    supabase
      .from("product_intelligence_items")
      .select("id, line, sku, name, readiness, attributes, ai, missing")
      .eq("organization_id", ws.organization.id)
      .eq("run_id", runId)
      .order("line")
      .limit(1000),
    supabase.from("listing_content").select("item_id, status, content, approved_at").eq("organization_id", ws.organization.id).eq("run_id", runId).limit(1000),
  ]);
  if (items.error) throw toServiceError(items.error, "load the analysed products");
  if (content.error) throw toServiceError(content.error, "load listing content");
  const byItem = new Map(content.data.map((c) => [c.item_id, c]));
  const rows = items.data.map((i) => {
    const c = byItem.get(i.id);
    const listing = c ? normaliseContent(c.content as unknown as ListingContent) : null;
    const insight = i.ai as unknown as (SkuInsight & { relevant_missing?: string[] }) | null;
    const facts = factsOf(i, brandName);
    return {
      itemId: i.id,
      sku: i.sku,
      name: i.name,
      status: c?.status ?? null,
      content: listing,
      approved_at: c?.approved_at ?? null,
      category: insight?.marketplace_category || null,
      attributes: attributesFromFacts(facts),
      missing: missingDetailsFor({ missing: i.missing ?? [], relevantMissing: insight?.relevant_missing, factsNeeded: listing?.facts_needed }),
    };
  });
  return { run, rows };
}

/** Rows for one marketplace export: approved only, or every written SKU with its status. */
export function exportRows(rows: NonNullable<Awaited<ReturnType<typeof getCatalogue>>>["rows"], includeDrafts: boolean): CatalogueRow[] {
  return rows
    .filter((r) => r.content && r.status && (includeDrafts || r.status === "approved"))
    .map((r) => ({ sku: r.sku, name: r.name, status: r.status!, content: r.content!, approved_at: r.approved_at, category: r.category, attributes: r.attributes, missing: r.missing }));
}

// ---------------------------------------------------------------------------
// Writing content with AI
// ---------------------------------------------------------------------------

export type GenerateResult = { written: number; reused: number; skipped: number };

/**
 * Writes drafts for a handful of SKUs (one small request, so the page can show
 * progress). SKUs with content are skipped unless `rewrite` is set; approved
 * content is never overwritten. Products whose facts match earlier content for
 * the same brand reuse it at no API cost.
 */
export async function generateListings(supabase: ServerSupabase, ws: Workspace, input: GenerateListingsInput): Promise<GenerateResult> {
  const run = await getRun(supabase, ws, input.run_id);
  if (!run || !run.brands) throw new ServiceError("Analysis not found.");
  const brand = run.brands;

  const [items, existing] = await Promise.all([
    supabase
      .from("product_intelligence_items")
      .select("id, line, sku, name, readiness, attributes, ai")
      .eq("organization_id", ws.organization.id)
      .eq("run_id", run.id)
      .in("id", input.item_ids),
    supabase.from("listing_content").select("id, item_id, status").eq("organization_id", ws.organization.id).in("item_id", input.item_ids),
  ]);
  if (items.error) throw toServiceError(items.error, "load the products");
  if (existing.error) throw toServiceError(existing.error, "load existing listings");
  const existingByItem = new Map(existing.data.map((e) => [e.item_id, e]));

  const targets = items.data
    .filter((i) => {
      const e = existingByItem.get(i.id);
      return !e || (input.rewrite && e.status !== "approved");
    })
    .map((i) => {
      const facts = factsOf(i, brand.name);
      return { item: i, facts, hash: hashFacts(facts), existingId: existingByItem.get(i.id)?.id ?? null };
    });
  const skipped = input.item_ids.length - targets.length;
  if (!targets.length) return { written: 0, reused: 0, skipped };

  const save = async (t: (typeof targets)[number], content: ListingContent, aiContent: ListingContent, model: string | null, reused: boolean) => {
    if (t.existingId) {
      const { error } = await supabase
        .from("listing_content")
        .update({
          status: "draft",
          content: content as unknown as Json,
          ai_content: aiContent as unknown as Json,
          facts_hash: t.hash,
          ai_model: model,
          reused,
          edited: false,
          approved_by: null,
          approved_at: null,
          updated_by: ws.user.id,
          updated_at: new Date().toISOString(),
        })
        .eq("id", t.existingId)
        .eq("status", "draft");
      if (error) throw toServiceError(error, "save the listing");
    } else {
      const { error } = await supabase.from("listing_content").insert({
        organization_id: ws.organization.id,
        brand_id: run.brand_id,
        run_id: run.id,
        item_id: t.item.id,
        sku: t.item.sku,
        name: t.item.name,
        content: content as unknown as Json,
        ai_content: aiContent as unknown as Json,
        facts_hash: t.hash,
        ai_model: model,
        reused,
        created_by: ws.user.id,
        updated_by: ws.user.id,
      });
      if (error) throw toServiceError(error, "save the listing");
    }
  };

  // 1. Reuse content written earlier for the same facts (this brand only), approved first.
  let reusedCount = 0;
  let toWrite = targets;
  if (!input.rewrite) {
    const { data: earlier, error } = await supabase
      .from("listing_content")
      .select("facts_hash, status, content, ai_content, ai_model, updated_at")
      .eq("organization_id", ws.organization.id)
      .eq("brand_id", run.brand_id)
      .in("facts_hash", [...new Set(targets.map((t) => t.hash))])
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) throw toServiceError(error, "look up earlier listings");
    const best = new Map<string, (typeof earlier)[number]>();
    for (const e of earlier) {
      const cur = best.get(e.facts_hash);
      if (!cur || (cur.status !== "approved" && e.status === "approved")) best.set(e.facts_hash, e);
    }
    toWrite = [];
    for (const t of targets) {
      const hit = best.get(t.hash);
      if (!hit) {
        toWrite.push(t);
        continue;
      }
      await save(t, normaliseContent(hit.content as unknown as ListingContent), normaliseContent(hit.ai_content as unknown as ListingContent), hit.ai_model, true);
      reusedCount += 1;
    }
  }

  // 2. Ask Claude for the rest, in one request.
  if (toWrite.length) {
    if (!isClaudeConfigured()) throw new ServiceError("AI writing is switched off: ANTHROPIC_API_KEY is not set on the server.");
    let result: Awaited<ReturnType<typeof writeListingsBatch>>;
    try {
      result = await withAiUsage({ supabase, ws, brandId: run.brand_id, agent: "listing-content" }, () => writeListingsBatch(
        { name: brand.name, category: brand.category },
        toWrite.map((t, i) => ({ ref: `p${i + 1}`, facts: t.facts })),
      ));
    } catch (err) {
      console.error("[listing-content ai]", err);
      throw new ServiceError(describeClaudeError(err));
    }
    let missed = 0;
    for (const [i, t] of toWrite.entries()) {
      const content = result.listings.get(`p${i + 1}`);
      if (!content) {
        missed += 1;
        continue;
      }
      await save(t, content, content, result.model, false);
    }
    if (missed === toWrite.length) throw new ServiceError("Claude didn't return content for these SKUs. Try again.");
    return { written: toWrite.length - missed, reused: reusedCount, skipped: skipped + missed };
  }
  return { written: 0, reused: reusedCount, skipped };
}

// ---------------------------------------------------------------------------
// Review: edit, approve, move back to draft
// ---------------------------------------------------------------------------

export async function saveListing(supabase: ServerSupabase, ws: Workspace, input: SaveListingInput) {
  const { data: current, error } = await supabase
    .from("listing_content")
    .select("id, run_id, item_id, sku, brand_id, content, ai_content")
    .eq("organization_id", ws.organization.id)
    .eq("id", input.id)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the listing");
  if (!current) throw new ServiceError("Listing not found.");

  const content = normaliseContent(input.content);
  if (input.approve && (!content.amazon_title || !content.flipkart_title || !content.description || content.bullets.filter(Boolean).length < 3)) {
    throw new ServiceError("Fill in both titles, the description and at least 3 bullet points before approving.");
  }
  const ai = normaliseContent(current.ai_content as unknown as ListingContent);
  const now = new Date().toISOString();
  const { error: saveError } = await supabase
    .from("listing_content")
    .update({
      content: content as unknown as Json,
      edited: JSON.stringify(content) !== JSON.stringify(ai),
      status: input.approve ? "approved" : "draft",
      approved_by: input.approve ? ws.user.id : null,
      approved_at: input.approve ? now : null,
      updated_by: ws.user.id,
      updated_at: now,
    })
    .eq("id", current.id);
  if (saveError) throw toServiceError(saveError, "save the listing");
  return current;
}

/** Moves an approved listing back to draft without changing its text. */
export async function unapproveListing(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase
    .from("listing_content")
    .update({ status: "draft", approved_by: null, approved_at: null, updated_by: ws.user.id, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .select("run_id, item_id")
    .maybeSingle();
  if (error) throw toServiceError(error, "update the listing");
  if (!data) throw new ServiceError("Listing not found.");
  return data;
}

// ---------------------------------------------------------------------------
// Asking the brand for missing details
// ---------------------------------------------------------------------------

/**
 * Sends the brand a request in their portal listing every SKU's missing
 * details, and puts a fill-in sheet in their documents. ElevanX never
 * invents ingredients, sizes, certifications or other product facts.
 */
export async function askBrandForMissingDetails(supabase: ServerSupabase, ws: Workspace, runId: string) {
  const data = await getCatalogue(supabase, ws, runId);
  if (!data || !data.run.brands) throw new ServiceError("Analysis not found.");
  const need = data.rows.filter((r) => r.missing.length);
  if (!need.length) throw new ServiceError("No SKU in this analysis is missing details.");
  const brandId = data.run.brand_id;

  let sheetNote = "";
  try {
    const date = new Date().toISOString().slice(0, 10);
    const file = new File([missingDetailsToCsv(need)], `missing-product-details-${date}.csv`, { type: "text/csv" });
    await uploadBrandFile(supabase, {
      organizationId: ws.organization.id,
      brandId,
      userId: ws.user.id,
      side: "agency",
      file,
      category: "sku_master",
      note: "Please fill in the 'Your answer' column and upload it back, or answer in Requests.",
    });
    sheetNote = "\n\nA sheet with the same list is in your Documents. Fill in the 'Your answer' column and upload it back, or reply here.";
  } catch (err) {
    // The request still goes out if file storage isn't set up.
    console.error("[missing details sheet]", err);
  }

  const details = `To finish your marketplace listings we need these details. We never make up product facts, so listings stay on hold until you confirm them.\n\n${missingDetailsText(need, 3600 - sheetNote.length)}${sheetNote}`;
  const { error } = await supabase.from("client_requests").insert({
    organization_id: ws.organization.id,
    brand_id: brandId,
    title: `Missing product details for ${need.length} SKU${need.length === 1 ? "" : "s"}`,
    details: details.slice(0, 4000),
    category: "listing",
    raised_by: "elevanx",
    created_by: ws.user.id,
  });
  if (error) throw toServiceError(error, "send the request to the brand");
  return { skus: need.length, brandId };
}
