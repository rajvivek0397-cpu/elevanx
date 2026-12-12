import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Json } from "@/types/database";
import { ServiceError, toServiceError } from "@/lib/services/errors";
import { logActivity } from "@/lib/services/activity";
import type { CatalogueProduct } from "@/lib/domain/audit-pricing";
import { STALE_RUN_MS } from "@/lib/domain/audits";
import { overallScore } from "@/lib/validation/audit-report";
import type { AuditStage, WebsiteAuditReport } from "@/lib/validation/website-audit";
import { runWebsiteAudit, saveWebsiteAuditRows } from "./website-audit";
import { loadMarketplaceLeakage } from "@/lib/services/marketplace-reports";
import { runLaunchAudit } from "./launch";
import { launchInputsSchema, type LaunchReport } from "@/lib/validation/launch-readiness";
import { AuditAnalysisError } from "./analyze";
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
    .update({
      status: "running",
      stage: "queued",
      progress: 0,
      review_status: "pending",
      reviewed_by: null,
      reviewed_at: null,
      started_at: new Date().toISOString(),
      completed_at: null,
      error_message: null,
    })
    .eq("organization_id", ws.organization.id)
    .eq("id", jobId)
    .or(`status.in.(queued,failed),and(status.eq.running,started_at.lt."${staleBefore}")`)
    .select("id, brands ( name )")
    .maybeSingle();
  if (error) throw toServiceError(error, "start the audit");
  if (!data) throw new ServiceError("This audit is already running or finished.");
  return { id: data.id, brandName: data.brands?.name ?? "brand" };
}

/** Records where a running audit is. Best effort: a failed update never stops the audit. */
async function setStage(supabase: ServerSupabase, ws: Workspace, jobId: string, stage: AuditStage, progress: number) {
  const { error } = await supabase
    .from("audit_jobs")
    .update({ stage, progress: Math.max(0, Math.min(100, Math.round(progress))) })
    .eq("organization_id", ws.organization.id)
    .eq("id", jobId)
    .eq("status", "running");
  if (error) console.error("[audit stage]", error.message);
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
    let report: WebsiteAuditReport | LaunchReport;
    let score: number | null = null;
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
      const result = await runWebsiteAudit(
        supabase,
        ws,
        config,
        { jobId, brandId: job.brand_id, brand, websiteUrl: job.website_url, auditType: job.audit_type, catalogue, marketplace },
        (stage, progress) => setStage(supabase, ws, jobId, stage, progress),
      );
      await setStage(supabase, ws, jobId, "saving", 95);
      await saveWebsiteAuditRows(supabase, ws, { jobId, brandId: job.brand_id }, result);
      report = result.report;
      score = result.report.overall_score;
      pagesAnalyzed = result.crawl.pages.filter((p) => p.evidence).length;
    }
    if (report.version !== 2) score = overallScore(report.areas);

    const { error: saveError } = await supabase
      .from("audit_jobs")
      .update({
        status: "completed",
        stage: "done",
        progress: 100,
        // Clients see it only after a staff member approves it.
        review_status: "pending",
        reviewed_by: null,
        reviewed_at: null,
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
      summary: `${job.audit_type === "launch" ? "Launch readiness" : "Website"} audit for ${brandName} completed${score !== null ? `: ${score}/100` : ""}, waiting for review`,
    });
  } catch (err) {
    const message =
      err instanceof FetchBlockedError || err instanceof AuditAnalysisError || err instanceof ServiceError
        ? err.message
        : "The audit failed unexpectedly. Try again.";
    if (!(err instanceof FetchBlockedError || err instanceof AuditAnalysisError)) console.error("[audit run]", err);
    await supabase
      .from("audit_jobs")
      .update({ status: "failed", stage: "failed", completed_at: new Date().toISOString(), error_message: message.slice(0, 500) })
      .eq("organization_id", ws.organization.id)
      .eq("id", jobId)
      .eq("status", "running");
    await logActivity(supabase, ws, { entityType: "audit_job", entityId: jobId, action: "failed", summary: `Brand health audit for ${brandName} failed` });
  }
}
