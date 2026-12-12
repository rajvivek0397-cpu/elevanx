import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import { ServiceError, toServiceError } from "@/lib/services/errors";
import { logActivity } from "@/lib/services/activity";
import { analysePricing, type CatalogueProduct } from "@/lib/domain/audit-pricing";
import { STALE_RUN_MS } from "@/lib/domain/audits";
import { overallScore, type AuditReport } from "@/lib/validation/audit-report";
import { collectSiteEvidence } from "./collect";
import { loadMarketplaceLeakage } from "@/lib/services/marketplace-reports";
import { runLaunchAudit } from "./launch";
import { launchInputsSchema, type LaunchReport } from "@/lib/validation/launch-readiness";
import { analyseBrand, AuditAnalysisError } from "./analyze";
import { FetchBlockedError } from "./safe-fetch";
import type { AuditEngineConfig } from "./config";

/**
 * Atomically moves a queued, failed or stalled job to "running".
 * Returns null when another request already claimed it.
 */
export async function claimAuditJob(supabase: ServerSupabase, ws: Workspace, jobId: string) {
  const staleBefore = new Date(Date.now() - STALE_RUN_MS).toISOString();
  const { data, error } = await supabase
    .from("audit_jobs")
    .update({ status: "running", started_at: new Date().toISOString(), completed_at: null, error_message: null })
    .eq("organization_id", ws.organization.id)
    .eq("id", jobId)
    .or(`status.in.(queued,failed),and(status.eq.running,started_at.lt."${staleBefore}")`)
    .select("id, brands ( name )")
    .maybeSingle();
  if (error) throw toServiceError(error, "start the audit");
  if (!data) throw new ServiceError("This audit is already running or finished.");
  return { id: data.id, brandName: data.brands?.name ?? "brand" };
}

/** Runs a claimed job end to end and records the result. Never throws. */
export async function executeAuditJob(supabase: ServerSupabase, ws: Workspace, jobId: string, config: AuditEngineConfig) {
  let brandName = "brand";
  try {
    const { data: job, error } = await supabase
      .from("audit_jobs")
      .select("id, brand_id, website_url, audit_type, launch_inputs, status, brands ( name, category, country )")
      .eq("organization_id", ws.organization.id)
      .eq("id", jobId)
      .maybeSingle();
    if (error) throw toServiceError(error, "load the audit");
    if (!job || job.status !== "running" || !job.brands) throw new ServiceError("The audit job is no longer running.");
    brandName = job.brands.name;

    const brand = { name: job.brands.name, category: job.brands.category, country: job.brands.country };
    let report: AuditReport | LaunchReport;
    let pagesAnalyzed: number | null = null;

    if (job.audit_type === "launch") {
      const inputs = launchInputsSchema.safeParse(job.launch_inputs);
      if (!inputs.success) throw new ServiceError("The launch checklist for this audit is missing or invalid. Start a new launch readiness audit.");
      report = await withAiUsage({ supabase, ws, brandId: job.brand_id, agent: "launch-audit" }, () => runLaunchAudit(supabase, ws, config, { brandId: job.brand_id, brand, inputs: inputs.data }));
    } else {
      if (!job.website_url) throw new ServiceError("This audit has no website address.");
      let catalogue: CatalogueProduct[] = [];
      if (job.audit_type === "advanced") {
        const { data: products, error: productsError } = await supabase
          .from("products")
          .select("sku, name, category, mrp, selling_price")
          .eq("organization_id", ws.organization.id)
          .eq("brand_id", job.brand_id)
          .limit(2000);
        if (productsError) throw toServiceError(productsError, "load the catalogue");
        catalogue = (products ?? []).map((p) => ({ ...p, mrp: Number(p.mrp), selling_price: Number(p.selling_price) }));
      }

      // Uploaded Amazon/Flipkart reports put rupee figures on sales leakage (any audit type).
      const marketplace = await loadMarketplaceLeakage(supabase, ws, job.brand_id, job.audit_type === "advanced" ? catalogue : undefined);
      const evidence = await collectSiteEvidence(job.website_url);
      const pricing = analysePricing(evidence.websiteProducts, catalogue);
      const websiteUrl = job.website_url;
      const auditType = job.audit_type;
      const { output } = await withAiUsage({ supabase, ws, brandId: job.brand_id, agent: "brand-audit" }, () => analyseBrand(config, {
        brand,
        websiteUrl,
        auditType,
        evidence,
        catalogue,
        pricing,
        marketplace,
      }));

      report = {
        ...output,
        version: 1,
        audit_type: job.audit_type,
        models: { extraction: config.extractionModel, analysis: config.analysisModel },
        generated_at: new Date().toISOString(),
        evidence: {
          pages: evidence.pages.map((p) => ({ url: p.url, title: p.title, status: p.status })),
          website_products_found: evidence.websiteProducts.length,
          catalogue_products: catalogue.length,
          matched_products: pricing.matches.length,
          price_mismatches: pricing.mismatches,
          images_reviewed: evidence.images.length,
          shopify_catalog: evidence.shopifyCatalog,
        },
        ...(marketplace ? { marketplace } : {}),
      };
      pagesAnalyzed = evidence.pages.length;
    }
    const score = overallScore(report.areas);

    const { error: saveError } = await supabase
      .from("audit_jobs")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        report: report as unknown as Json,
        overall_score: score,
        model: config.analysisModel,
        pages_analyzed: pagesAnalyzed,
      })
      .eq("organization_id", ws.organization.id)
      .eq("id", jobId)
      .eq("status", "running");
    if (saveError) throw toServiceError(saveError, "save the audit report");

    await logActivity(supabase, ws, {
      entityType: "audit_job",
      entityId: jobId,
      action: "completed",
      summary: `${job.audit_type === "launch" ? "Launch readiness" : "Brand health"} audit for ${brandName} completed${score !== null ? `: ${score}/100` : ""}`,
    });
  } catch (err) {
    const message =
      err instanceof FetchBlockedError || err instanceof AuditAnalysisError || err instanceof ServiceError
        ? err.message
        : "The audit failed unexpectedly. Try again.";
    if (!(err instanceof FetchBlockedError || err instanceof AuditAnalysisError)) console.error("[audit run]", err);
    await supabase
      .from("audit_jobs")
      .update({ status: "failed", completed_at: new Date().toISOString(), error_message: message.slice(0, 500) })
      .eq("organization_id", ws.organization.id)
      .eq("id", jobId)
      .eq("status", "running");
    await logActivity(supabase, ws, { entityType: "audit_job", entityId: jobId, action: "failed", summary: `Brand health audit for ${brandName} failed` });
  }
}
