import "server-only";
import { createHash } from "node:crypto";
import type { PostgrestError } from "@supabase/supabase-js";
import { withAiUsage } from "@/lib/ai/usage";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import { normalizeSku } from "@/lib/domain/format";
import type { Marketplace } from "@/lib/domain/marketplace-report";
import {
  analyseReturns,
  LOSS_ASSUMPTIONS,
  returnsFromOrders,
  type AnalysisItem,
  type AnalysisOrder,
  type AnalysisReturn,
  type ReasonCategory,
  type ReturnsAnalysis,
  type ReturnsRow,
  type SheetReturnLine,
} from "@/lib/domain/returns";
import type { ImportReturnsReportInput, OrderLineInput } from "@/lib/validation/returns";
import { describeClaudeError, isClaudeConfigured } from "@/lib/ai/claude";
import { PROMPT_VERSION, returnsReportSchema, writeReturnsReport, type ReturnsReport } from "@/lib/ai/returns";
import { isSchemaError, ServiceError, toServiceError } from "./errors";
import { insertInChunks, saveUpload } from "./marketplace-reports";

// Returns & RTO Intelligence. Orders come from the orders reports uploaded
// for every agent under Brand audits -> Marketplace reports; returns come
// from the Amazon and Flipkart returns reports uploaded in the same place,
// and from returned or RTO lines in the orders reports.

const PAGE = 1000;
const MAX_ROWS = 120_000;
const CHUNK = 500;

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

export type OrdersSaved = { orders: number; items: number; returns: number };

/**
 * Saves the order lines of an orders report against its upload, and the
 * returned or RTO lines found in it. Upserts, so a newer report of the same
 * dates just takes the orders over. Returns null (and saves nothing) when the
 * Returns & RTO database update hasn't been run yet, so the sales upload
 * still works.
 */
export async function saveOrderLines(
  supabase: ServerSupabase,
  ws: Workspace,
  input: { brandId: string; marketplace: Marketplace; uploadId: string; lines: OrderLineInput[] },
): Promise<OrdersSaved | null> {
  const org = ws.organization.id;
  const own = { organization_id: org, brand_id: input.brandId, upload_id: input.uploadId, marketplace: input.marketplace };
  const lines = input.lines.map((l) => ({ ...l, sku: normalizeSku(l.sku) }));
  const byOrder = new Map<string, OrderLineInput[]>();
  for (const l of lines) byOrder.set(l.marketplace_order_id, [...(byOrder.get(l.marketplace_order_id) ?? []), l]);
  const orders = [...byOrder.entries()].map(([id, ls]) => {
    const first = ls[0];
    const values = ls.map((l) => l.item_value).filter((v): v is number => v !== null);
    return {
      ...own,
      marketplace_order_id: id,
      order_date: first.order_date,
      order_status: first.order_status,
      payment_method: ls.find((l) => l.payment_method !== "unknown")?.payment_method ?? "unknown",
      customer_pincode: ls.find((l) => l.customer_pincode)?.customer_pincode ?? null,
      customer_city: first.customer_city,
      customer_state: first.customer_state,
      courier_partner: ls.find((l) => l.courier_partner)?.courier_partner ?? null,
      fulfilment_channel: first.fulfilment_channel,
      order_value: values.length ? Math.round(values.reduce((a, b) => a + b, 0) * 100) / 100 : null,
      updated_at: new Date().toISOString(),
    };
  });

  let items = 0;
  for (let i = 0; i < orders.length; i += CHUNK) {
    const chunk = orders.slice(i, i + CHUNK);
    const { data, error } = await supabase.from("orders").upsert(chunk, { onConflict: "brand_id,marketplace,marketplace_order_id" }).select("id, marketplace_order_id");
    if (error) {
      if (isSchemaError(error)) return null;
      throw toServiceError(error, "save the orders");
    }
    const idOf = new Map(data.map((o) => [o.marketplace_order_id, o.id]));
    const rows = chunk.flatMap((o) =>
      (byOrder.get(o.marketplace_order_id) ?? []).map((l) => ({
        organization_id: org,
        brand_id: input.brandId,
        order_id: idOf.get(o.marketplace_order_id)!,
        sku: l.sku,
        quantity: l.quantity,
        item_value: l.item_value,
        item_status: l.item_status,
        updated_at: new Date().toISOString(),
      })),
    );
    await insertInChunks(rows, (c) => supabase.from("order_items").upsert(c, { onConflict: "order_id,sku" }), "save the order lines");
    items += rows.length;
  }

  const returns = await saveReturnLines(supabase, ws, { ...input, lines: returnsFromOrders(lines), source: "orders_report" });
  return { orders: orders.length, items, returns };
}

/** Saves return lines. Lines from an orders report never overwrite a line from a returns report. */
async function saveReturnLines(
  supabase: ServerSupabase,
  ws: Workspace,
  input: { brandId: string; marketplace: Marketplace; uploadId: string; lines: SheetReturnLine[]; source: "returns_report" | "orders_report" },
) {
  let lines = input.lines.map((l) => ({ ...l, sku: normalizeSku(l.sku) }));
  if (!lines.length) return 0;
  if (input.source === "orders_report") {
    const fromReport = new Set<string>();
    const ids = [...new Set(lines.map((l) => l.marketplace_order_id))];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await supabase
        .from("returns")
        .select("marketplace_order_id, sku")
        .eq("organization_id", ws.organization.id)
        .eq("brand_id", input.brandId)
        .eq("marketplace", input.marketplace)
        .eq("source", "returns_report")
        .in("marketplace_order_id", ids.slice(i, i + 200));
      if (error) throw toServiceError(error, "check the existing returns");
      for (const r of data) fromReport.add(`${r.marketplace_order_id}|${r.sku}`);
    }
    lines = lines.filter((l) => !fromReport.has(`${l.marketplace_order_id}|${l.sku}`));
  }
  const rows = lines.map((l) => ({
    ...l,
    organization_id: ws.organization.id,
    brand_id: input.brandId,
    upload_id: input.uploadId,
    marketplace: input.marketplace,
    source: input.source,
    updated_at: new Date().toISOString(),
  }));
  await insertInChunks(rows, (c) => supabase.from("returns").upsert(c, { onConflict: "brand_id,marketplace,marketplace_order_id,sku" }), "save the returns");
  return rows.length;
}

/** Links returns to their orders and products. Never fails an upload. */
export async function linkBrandReturns(supabase: ServerSupabase, brandId: string) {
  const { error } = await supabase.rpc("link_brand_returns", { brand: brandId });
  if (error) console.error("[link_brand_returns]", error.code, error.message);
}

export type ReturnsImportResult = { lines: number; replaced: number; customerReturns: number; rto: number };

export async function importReturnsReport(supabase: ServerSupabase, ws: Workspace, input: ImportReturnsReportInput): Promise<ReturnsImportResult> {
  const { data: brand, error } = await supabase.from("brands").select("id").eq("organization_id", ws.organization.id).eq("id", input.brand_id).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  if (!brand) throw new ServiceError("Brand not found.");
  const replaced = await saveUpload(
    supabase,
    ws,
    {
      brand_id: input.brand_id,
      marketplace: input.marketplace,
      kind: "returns",
      file_name: input.file_name,
      rows: input.lines.length,
      skus: new Set(input.lines.map((l) => normalizeSku(l.sku))).size,
      period_start: input.period_start,
      period_end: input.period_end,
    },
    async (uploadId) => {
      await saveReturnLines(supabase, ws, { brandId: input.brand_id, marketplace: input.marketplace, uploadId, lines: input.lines, source: "returns_report" });
    },
  );
  await linkBrandReturns(supabase, input.brand_id);
  const sum = (t: string) => input.lines.filter((l) => l.return_type === t).reduce((n, l) => n + l.quantity, 0);
  return { lines: input.lines.length, replaced, customerReturns: sum("customer_return"), rto: sum("rto") };
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

class SchemaMissing extends Error {}

async function readPaged<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>, context: string) {
  const out: T[] = [];
  for (let at = 0; at < MAX_ROWS; at += PAGE) {
    const { data, error } = await read(at, at + PAGE - 1);
    if (error) {
      if (isSchemaError(error)) throw new SchemaMissing();
      throw toServiceError(error, context);
    }
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) break;
  }
  return out;
}

const num = (v: number | string | null) => (v === null ? null : Number(v));

/**
 * Orders, items, returns and products of one brand, analysed. orgId limits
 * the reads to the agency's organization; the client portal passes null and
 * relies on RLS (a client user only sees their own brands). Returns null when
 * the database update for this agent hasn't been run.
 */
export async function loadReturnsAnalysis(supabase: ServerSupabase, brandId: string, orgId: string | null) {
  try {
    const [orders, items, returns, products] = await Promise.all([
      readPaged((from, to) => {
        let q = supabase.from("orders").select("id, marketplace, marketplace_order_id, order_date, payment_method, customer_pincode, customer_city, courier_partner").eq("brand_id", brandId);
        if (orgId) q = q.eq("organization_id", orgId);
        return q.order("id").range(from, to);
      }, "load the orders"),
      readPaged((from, to) => {
        let q = supabase.from("order_items").select("order_id, sku, quantity, item_value, item_status").eq("brand_id", brandId);
        if (orgId) q = q.eq("organization_id", orgId);
        return q.order("id").range(from, to);
      }, "load the order lines"),
      readPaged((from, to) => {
        let q = supabase
          .from("returns")
          .select("marketplace, marketplace_order_id, sku, return_type, reason_category, return_reason, quantity, order_value, return_status, payment_method, courier_partner, customer_pincode, return_date, source")
          .eq("brand_id", brandId);
        if (orgId) q = q.eq("organization_id", orgId);
        return q.order("id").range(from, to);
      }, "load the returns"),
      readPaged((from, to) => {
        let q = supabase.from("products").select("sku, name, selling_price").eq("brand_id", brandId);
        if (orgId) q = q.eq("organization_id", orgId);
        return q.order("sku").range(from, to);
      }, "load the products"),
    ]);
    return analyseReturns({
      orders: orders as AnalysisOrder[],
      items: items.map((i): AnalysisItem => ({ ...i, item_value: num(i.item_value) })),
      returns: returns.map((r): AnalysisReturn => ({ ...r, reason_category: r.reason_category as ReasonCategory, order_value: num(r.order_value) })),
      products: products.map((p) => ({ ...p, selling_price: num(p.selling_price) })),
    });
  } catch (err) {
    if (err instanceof SchemaMissing) return null;
    throw err;
  }
}

/** Every brand with its order and returns numbers, for the agent's front page and the command centre. */
export async function listReturnsBrands(supabase: ServerSupabase, ws: Workspace) {
  const org = ws.organization.id;
  const [brands, summary, reports, uploads] = await Promise.all([
    supabase.from("brands").select("id, name, category").eq("organization_id", org).order("name").limit(500),
    supabase.from("returns_brand_summary").select("*").eq("organization_id", org).limit(1000),
    supabase.from("returns_reports").select("brand_id, updated_at").eq("organization_id", org).limit(1000),
    supabase.from("marketplace_report_uploads").select("brand_id, kind").eq("organization_id", org).in("kind", ["sales", "returns"]).limit(5000),
  ]);
  if (brands.error) throw toServiceError(brands.error, "load brands");
  if (isSchemaError(summary.error) || isSchemaError(reports.error)) return null;
  if (summary.error) throw toServiceError(summary.error, "load the returns summary");
  if (reports.error) throw toServiceError(reports.error, "load the returns reports");
  if (uploads.error) throw toServiceError(uploads.error, "load the marketplace reports");
  const sumBy = new Map(summary.data.map((s) => [s.brand_id, s]));
  const reportAt = new Map(reports.data.map((r) => [r.brand_id, r.updated_at]));
  return brands.data.map((b) => {
    const s = sumBy.get(b.id);
    const shipped = Number(s?.shipped_units ?? 0);
    const cr = Number(s?.customer_return_units ?? 0);
    const rto = Number(s?.rto_units ?? 0);
    const pct = (n: number) => (shipped > 0 ? Math.round((n / shipped) * 1000) / 10 : null);
    return {
      ...b,
      shipped,
      customerReturns: cr,
      rto,
      customerReturnRatePct: pct(cr),
      rtoRatePct: pct(rto),
      returnedValue: Number(s?.returned_value ?? 0),
      lastOrder: s?.last_order ?? null,
      returnsFiles: uploads.data.filter((u) => u.brand_id === b.id && u.kind === "returns").length,
      salesFiles: uploads.data.filter((u) => u.brand_id === b.id && u.kind === "sales").length,
      reportAt: reportAt.get(b.id) ?? null,
    };
  });
}

function reportPayload(brand: { name: string; category: string }, a: ReturnsAnalysis) {
  const row = (r: ReturnsRow) => ({
    name: r.label,
    units_shipped: r.shipped,
    customer_return_units: r.customerReturns,
    rto_units: r.rto,
    customer_return_rate_pct: r.customerReturnRatePct,
    rto_rate_pct: r.rtoRatePct,
    sales_value_returned: r.valueReturned,
    money_lost: r.moneyLost,
    low_volume: r.lowVolume,
  });
  return {
    brand,
    currency: "INR",
    orders_from: a.period.from,
    orders_to: a.period.to,
    assumptions: {
      rto_shipping_cost_per_unit: LOSS_ASSUMPTIONS.rtoShippingPerUnit,
      customer_return_shipping_cost_per_unit: LOSS_ASSUMPTIONS.customerReturnShippingPerUnit,
      written_off_reasons: LOSS_ASSUMPTIONS.writeOffReasons,
      high_customer_return_rate_pct: 10,
      high_rto_rate_pct: 15,
    },
    totals: {
      orders: a.totals.orders,
      units_shipped: a.totals.shipped,
      units_cancelled: a.totals.cancelledUnits,
      customer_return_units: a.totals.customerReturns,
      rto_units: a.totals.rto,
      customer_return_rate_pct: a.totals.customerReturnRatePct,
      rto_rate_pct: a.totals.rtoRatePct,
      sales_value_returned: a.totals.valueReturned,
      money_lost: a.totals.moneyLost,
      of_which_shipping: a.totals.shippingCost,
      of_which_damaged_or_defective_stock: a.totals.writeOff,
      units_still_on_the_way_back: a.totals.openReturns,
      returned_units_outside_uploaded_orders: a.totals.outsideOrders,
    },
    by_marketplace: a.byMarketplace.map((m) => ({ ...row(m), has_orders_report: m.hasOrders, has_returns_report: m.hasReturnsReport })),
    by_payment_method: a.byPayment.map(row),
    worst_skus: a.bySku.slice(0, 20).map((s) => ({ sku: s.key, product: s.name?.slice(0, 100) ?? null, ...row(s), top_customer_return_reason: s.topReason, flags: s.flags })),
    worst_pincodes: a.byPincode.slice(0, 15).map((p) => ({ pincode: p.key, city: p.city, ...row(p) })),
    by_courier: a.byCourier.slice(0, 10).map(row),
    reasons: a.reasons.slice(0, 15).map((r) => ({ problem: r.type, reason: r.category, units: r.units, sales_value: r.value, share_of_all_returns_pct: r.sharePct })),
    data_notes: a.notes,
  };
}

const hashPayload = (payload: unknown) => createHash("sha256").update(JSON.stringify({ v: PROMPT_VERSION, p: payload })).digest("hex");

async function loadBrand(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase.from("brands").select("id, name, category").eq("organization_id", ws.organization.id).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  return data;
}

async function loadUploads(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase
    .from("marketplace_report_uploads")
    .select("id, marketplace, kind, file_name, row_count, period_start, period_end, created_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .in("kind", ["sales", "returns"])
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) throw toServiceError(error, "load the reports");
  return data;
}

export type StoredReturnsReport = { content: ReturnsReport; model: string | null; updatedAt: string; stale: boolean };

/** Everything the brand's Returns & RTO page shows. null = no such brand; analysis null = run the database update. */
export async function getBrandReturns(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const brand = await loadBrand(supabase, ws, brandId);
  if (!brand) return null;
  const [analysis, uploads] = await Promise.all([loadReturnsAnalysis(supabase, brandId, ws.organization.id), loadUploads(supabase, ws, brandId)]);
  if (!analysis) return { brand, uploads, analysis: null, report: null };
  const inputsHash = hashPayload(reportPayload(brand, analysis));
  const { data, error } = await supabase.from("returns_reports").select("report, inputs_hash, ai_model, updated_at").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the returns report");
  const parsed = data ? returnsReportSchema.safeParse(data.report) : null;
  const report: StoredReturnsReport | null = data && parsed?.success ? { content: parsed.data, model: data.ai_model, updatedAt: data.updated_at, stale: data.inputs_hash !== inputsHash } : null;
  return { brand, uploads, analysis, report };
}

/** The latest Claude report for the client portal (RLS limits it to the client's brands). */
export async function getPortalReturnsReport(supabase: ServerSupabase, brandId: string) {
  const { data, error } = await supabase.from("returns_reports").select("report, updated_at").eq("brand_id", brandId).maybeSingle();
  if (error) {
    if (isSchemaError(error)) return null;
    throw toServiceError(error, "load the returns report");
  }
  const parsed = data ? returnsReportSchema.safeParse(data.report) : null;
  return data && parsed?.success ? { content: parsed.data, updatedAt: data.updated_at } : null;
}

// ---------------------------------------------------------------------------
// Claude report
// ---------------------------------------------------------------------------

export async function generateReturnsReport(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<{ reused: boolean }> {
  const brand = await loadBrand(supabase, ws, brandId);
  if (!brand) throw new ServiceError("Brand not found.");
  const analysis = await loadReturnsAnalysis(supabase, brandId, ws.organization.id);
  if (!analysis) throw new ServiceError("Run the Returns & RTO database update first (supabase/sql-editor/2026-12-12-returns-rto-4-steps.sql).");
  if (!analysis.totals.shipped && !analysis.totals.customerReturns && !analysis.totals.rto) {
    throw new ServiceError("Upload an Amazon or Flipkart orders report or returns report first (Brand audits → Marketplace reports).");
  }
  const payload = reportPayload(brand, analysis);
  const inputsHash = hashPayload(payload);
  const { data: existing, error } = await supabase.from("returns_reports").select("id, inputs_hash").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the returns report");
  if (existing?.inputs_hash === inputsHash) return { reused: true };

  if (!isClaudeConfigured()) throw new ServiceError("AI reports are switched off: ANTHROPIC_API_KEY is not set on the server.");
  let result: Awaited<ReturnType<typeof writeReturnsReport>>;
  try {
    result = await withAiUsage({ supabase, ws, brandId, agent: "returns-rto" }, () => writeReturnsReport(payload));
  } catch (err) {
    console.error("[returns ai]", err);
    throw new ServiceError(describeClaudeError(err));
  }
  const report = result.report as unknown as Json;
  const { error: saveError } = existing
    ? await supabase
        .from("returns_reports")
        .update({ report, inputs_hash: inputsHash, ai_model: result.model, created_by: ws.user.id, updated_at: new Date().toISOString() })
        .eq("id", existing.id)
    : await supabase.from("returns_reports").insert({ organization_id: ws.organization.id, brand_id: brandId, report, inputs_hash: inputsHash, ai_model: result.model, created_by: ws.user.id });
  if (saveError) throw toServiceError(saveError, "save the returns report");
  return { reused: false };
}
