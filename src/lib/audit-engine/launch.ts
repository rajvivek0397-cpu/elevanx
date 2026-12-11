import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import { toServiceError } from "@/lib/services/errors";
import { getPricingSettings } from "@/lib/services/pricing";
import { catalogueFacts, marginsByMarketplace, type LaunchSku } from "@/lib/domain/launch-readiness";
import type { CatalogueSummary } from "@/lib/domain/product-intelligence";
import {
  LAUNCH_MARKETPLACE_LABELS,
  LAUNCH_QUESTION_KEYS,
  launchAnswerLabel,
  launchModelOutputSchema,
  type LaunchInputs,
  type LaunchReport,
} from "@/lib/validation/launch-readiness";
import { AuditAnalysisError, client, describeApiError, FALLBACK_MODELS } from "./analyze";
import type { AuditEngineConfig } from "./config";

const LAUNCH_SYSTEM = `You are the Launch Readiness agent at ElevanX, an e-commerce accelerator that takes Indian D2C and retail brands online for the first time, on marketplaces such as Amazon.in, Flipkart, Myntra, Nykaa, Meesho, AJIO and JioMart.

The brand has no website and no marketplace listings yet. From the evidence supplied, judge how ready it is to start selling and plan the launch. Rules:
- Use only the supplied evidence: the checklist answers, catalogue facts, product data analysis and margin numbers. Never invent products, documents, prices, fees or sales figures.
- All numbers (margins, counts, percentages) were calculated by code. Quote them as given; do not recompute them.
- Score each area 0-100 (higher = more ready). If the evidence is too thin to judge an area, set assessed=false and score=null, and say why in limitations. Margins can only be judged for SKUs with costs.
- Indian marketplace basics to apply: sellers need GST registration (GSTIN) and a bank account; Amazon Brand Registry needs a registered or applied-for trademark; food needs FSSAI, many electronics and toys need BIS; packaged goods need MRP, net quantity and maker details on the pack (Legal Metrology); listings need HSN code and GST rate; main images on Amazon and Flipkart need a plain white background. Say "check the marketplace's current rules" where requirements vary by category.
- Recommend 2-4 marketplaces that fit the brand's category and readiness, best first. Prefer a focused start over listing everywhere at once. Include the brand's own targets if they make sense, and say plainly if one does not.
- The launch plan must be realistic for a small team: phases with concrete steps, from today to the first orders.
- Blockers are only things that stop listing entirely (e.g. no GST registration). Write for a brand owner: plain English, specific, actionable. Use ₹ for rupees.`;

type PiItem = { sku: string; name: string; attributes: unknown; readiness: number; missing: string[] };

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Loads the brand's SKUs (latest product analysis first, else the catalogue), costs and fee settings. */
async function loadLaunchData(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const org = ws.organization.id;
  const { data: run, error: runError } = await supabase
    .from("product_intelligence_runs")
    .select("id, file_name, sku_count, summary, created_at")
    .eq("organization_id", org)
    .eq("brand_id", brandId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (runError) throw toServiceError(runError, "load the product analysis");

  let skus: LaunchSku[] = [];
  let lowestReadiness: { sku: string; name: string; readiness: number; missing: string[] }[] = [];
  if (run) {
    const { data: items, error } = await supabase
      .from("product_intelligence_items")
      .select("sku, name, attributes, readiness, missing")
      .eq("organization_id", org)
      .eq("run_id", run.id)
      .order("line")
      .limit(1000);
    if (error) throw toServiceError(error, "load analysed products");
    skus = (items as PiItem[]).map((i) => {
      const a = (i.attributes ?? {}) as Record<string, unknown>;
      return { sku: i.sku, name: i.name, category: str(a.category), mrp: n(a.mrp), sellingPrice: n(a.selling_price), gstRate: n(a.gst_rate), weight: str(a.weight), dimensions: str(a.dimensions) };
    });
    lowestReadiness = [...(items as PiItem[])]
      .sort((a, b) => a.readiness - b.readiness)
      .slice(0, 10)
      .map((i) => ({ sku: i.sku, name: i.name, readiness: i.readiness, missing: i.missing.slice(0, 8) }));
  } else {
    const { data: products, error } = await supabase
      .from("products")
      .select("sku, name, category, mrp, selling_price")
      .eq("organization_id", org)
      .eq("brand_id", brandId)
      .limit(2000);
    if (error) throw toServiceError(error, "load the catalogue");
    skus = products.map((p) => ({ sku: p.sku, name: p.name, category: p.category ?? undefined, mrp: Number(p.mrp), sellingPrice: Number(p.selling_price) }));
  }

  const { data: costs, error: costsError } = await supabase
    .from("pricing_costs")
    .select("sku, unit_cost, packaging_cost, other_cost")
    .eq("organization_id", org)
    .eq("brand_id", brandId)
    .limit(5000);
  if (costsError) throw toServiceError(costsError, "load SKU costs");
  const costBySku = new Map(costs.map((c) => [c.sku, { unitCost: Number(c.unit_cost), packagingCost: Number(c.packaging_cost), otherCost: Number(c.other_cost) }]));
  skus = skus.map((s) => ({ ...s, costs: costBySku.get(s.sku) }));

  const { settings } = await getPricingSettings(supabase, ws);
  return { run, skus, lowestReadiness, settings };
}

export type LaunchJob = { brandId: string; brand: { name: string; category: string; country: string }; inputs: LaunchInputs };

export async function runLaunchAudit(supabase: ServerSupabase, ws: Workspace, config: AuditEngineConfig, job: LaunchJob): Promise<LaunchReport> {
  const { run, skus, lowestReadiness, settings } = await loadLaunchData(supabase, ws, job.brandId);
  const facts = catalogueFacts(skus);
  const margins = facts.withCosts ? marginsByMarketplace(skus, settings) : [];
  const summary = run ? (run.summary as unknown as Partial<CatalogueSummary>) : null;

  const evidence = {
    brand: job.brand,
    checklist: Object.fromEntries(LAUNCH_QUESTION_KEYS.map((k) => [k, launchAnswerLabel(k, job.inputs[k])])),
    target_marketplaces: job.inputs.target_marketplaces.map((m) => LAUNCH_MARKETPLACE_LABELS[m]),
    notes_from_team: job.inputs.notes ?? null,
    catalogue: facts,
    product_data_analysis: summary
      ? {
          file: run?.file_name,
          analysed_on: run?.created_at,
          average_readiness: summary.averageReadiness,
          average_completeness: summary.averageCompleteness,
          ready_to_list: summary.readyToList,
          needs_work: summary.needsWork,
          critical: summary.critical,
          attribute_coverage: summary.coverage?.map((c) => ({ attribute: c.label, importance: c.importance, percent_of_skus: c.percent })),
          top_issues: summary.issues?.slice(0, 12).map((i) => ({ issue: i.title, severity: i.severity, skus: i.count })),
          lowest_readiness_skus: lowestReadiness,
        }
      : "No product data analysis yet: only SKU, name, category and prices are known.",
    margins: margins.length
      ? {
          note: `Calculated with the organisation's fee settings (${settings.amazon.checked || settings.flipkart.checked ? "some checked against seller accounts" : "ElevanX default estimates, not yet checked against seller accounts"}), ${settings.zone} shipping, at each SKU's planned selling price.`,
          by_marketplace: margins,
        }
      : "No SKU costs entered yet, so margins could not be calculated.",
  };

  try {
    const res = await client(config).beta.messages.parse({
      model: config.analysisModel,
      max_tokens: 16000,
      system: LAUNCH_SYSTEM,
      ...(FALLBACK_MODELS.has(config.analysisModel) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      output_config: { effort: "high", format: betaZodOutputFormat(launchModelOutputSchema) },
      messages: [{ role: "user", content: `Launch readiness evidence:\n${JSON.stringify(evidence)}\n\nWrite the launch readiness report.` }],
    });
    if (res.stop_reason === "refusal") throw new AuditAnalysisError("The AI declined to write this report.");
    if (res.stop_reason === "max_tokens") throw new AuditAnalysisError("The AI report was cut off. Try again.");
    const parsed = launchModelOutputSchema.safeParse(res.parsed_output);
    if (!parsed.success) throw new AuditAnalysisError("The AI report did not have the expected shape.");
    return {
      ...parsed.data,
      version: 1,
      audit_type: "launch",
      models: { analysis: config.analysisModel },
      generated_at: new Date().toISOString(),
      inputs: job.inputs,
      evidence: {
        catalogue_skus: facts.skus,
        product_analysis: run && summary ? { file: run.file_name, skus: run.sku_count, average_readiness: summary.averageReadiness ?? 0, ready_to_list: summary.readyToList ?? 0 } : null,
        skus_with_costs: facts.withCosts,
        marketplaces_priced: margins.filter((m) => m.skusPriced).map((m) => m.marketplace),
      },
    };
  } catch (err) {
    if (err instanceof AuditAnalysisError) throw err;
    console.error("[launch audit]", err);
    throw new AuditAnalysisError(describeApiError(err));
  }
}
