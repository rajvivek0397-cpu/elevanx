import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Database, Json, Tables } from "@/types/database";
import { ServiceError, toServiceError } from "./errors";
import { createBrand } from "./brands";
import { collectSiteEvidence } from "@/lib/audit-engine/collect";
import { analyseBrand, AuditAnalysisError } from "@/lib/audit-engine/analyze";
import { FetchBlockedError } from "@/lib/audit-engine/safe-fetch";
import type { AuditEngineConfig } from "@/lib/audit-engine/config";
import { analysePricing } from "@/lib/domain/audit-pricing";
import { STALE_RUN_MS } from "@/lib/domain/audits";
import { auditReportSchema, overallScore, type AuditReport } from "@/lib/validation/audit-report";
import { brandInputSchema } from "@/lib/validation/brand";
import { findBrandsOnWeb, writeSalesEmails } from "@/lib/ai/sales";
import { describeClaudeError } from "@/lib/ai/claude";
import {
  ANSWERED_STAGES,
  SALES_STAGE_LABELS,
  measurePresence,
  nextFollowUp,
  todayInIndia,
  type ProspectImportRow,
  type SalesActivityKind,
  type SalesPresence,
  type SalesStage,
} from "@/lib/domain/sales";
import type { DraftEmailsInput, FindBrandsInput, PipelineUpdate, ProspectInput, SuggestedProspect } from "@/lib/validation/sales";

export type SalesProspect = Tables<"sales_prospects">;
export type SalesEmail = Tables<"sales_emails">;
export type SalesActivity = Tables<"sales_activities">;

const LIST_COLUMNS =
  "id, company_name, website_url, category, city, contact_name, contact_email, source, stage, next_follow_up_on, last_contacted_on, presence, audit_status, audit_score, created_at, updated_at";

export async function listProspects(supabase: ServerSupabase, ws: Workspace) {
  const { data, error } = await supabase
    .from("sales_prospects")
    .select(LIST_COLUMNS)
    .eq("organization_id", ws.organization.id)
    .order("updated_at", { ascending: false })
    .limit(2000);
  if (error) throw toServiceError(error, "load prospects");
  return data;
}

export async function getProspect(supabase: ServerSupabase, ws: Workspace, id: string) {
  const [prospect, emails, activities] = await Promise.all([
    supabase.from("sales_prospects").select("*").eq("organization_id", ws.organization.id).eq("id", id).maybeSingle(),
    supabase.from("sales_emails").select("*").eq("organization_id", ws.organization.id).eq("prospect_id", id).order("step"),
    supabase
      .from("sales_activities")
      .select("id, kind, summary, created_at, created_by")
      .eq("organization_id", ws.organization.id)
      .eq("prospect_id", id)
      .order("created_at", { ascending: false })
      .limit(200),
  ]);
  if (prospect.error) throw toServiceError(prospect.error, "load the prospect");
  if (emails.error) throw toServiceError(emails.error, "load the emails");
  if (activities.error) throw toServiceError(activities.error, "load the history");
  if (!prospect.data) return null;
  return { prospect: prospect.data, emails: emails.data, activities: activities.data };
}

/** The stored audit, checked against the report schema so a bad row can't break the page. */
export function parseProspectAudit(audit: Json | null): AuditReport | null {
  if (!audit) return null;
  const parsed = auditReportSchema.safeParse(audit);
  return parsed.success ? parsed.data : null;
}

export function parsePresence(presence: Json | null): SalesPresence | null {
  if (!presence || typeof presence !== "object" || Array.isArray(presence)) return null;
  const p = presence as Partial<SalesPresence>;
  return typeof p.verdict === "string" && Array.isArray(p.marketplace_links) ? (p as SalesPresence) : null;
}

export async function logSalesActivity(supabase: ServerSupabase, ws: Workspace, prospectId: string, kind: SalesActivityKind, summary: string) {
  const { error } = await supabase.from("sales_activities").insert({
    organization_id: ws.organization.id,
    prospect_id: prospectId,
    kind,
    summary: summary.trim().slice(0, 1000) || kind,
    created_by: ws.user.id,
  });
  if (error) console.error("[sales_activities]", error.message);
}

function duplicateNameError(error: { code?: string; message: string }) {
  return error.code === "23505" && error.message.includes("sales_prospects_org_name_key");
}

export async function createProspect(supabase: ServerSupabase, ws: Workspace, input: ProspectInput) {
  const { data, error } = await supabase
    .from("sales_prospects")
    .insert({ ...input, organization_id: ws.organization.id, source: "manual", created_by: ws.user.id })
    .select("id, company_name")
    .single();
  if (error) {
    if (duplicateNameError(error)) throw new ServiceError(`${input.company_name} is already in the pipeline.`);
    throw toServiceError(error, "add the prospect");
  }
  await logSalesActivity(supabase, ws, data.id, "created", "Added by hand");
  return data;
}

export async function updateProspect(supabase: ServerSupabase, ws: Workspace, id: string, input: ProspectInput) {
  const { data, error } = await supabase
    .from("sales_prospects")
    .update({ ...input, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) {
    if (duplicateNameError(error)) throw new ServiceError(`Another prospect is already called ${input.company_name}.`);
    throw toServiceError(error, "save the prospect");
  }
  if (!data) throw new ServiceError("That prospect was not found.");
}

export async function deleteProspect(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase.from("sales_prospects").delete().eq("organization_id", ws.organization.id).eq("id", id).select("company_name").maybeSingle();
  if (error) throw toServiceError(error, "delete the prospect");
  if (!data) throw new ServiceError("That prospect was not found.");
  return data.company_name;
}

async function existingNames(supabase: ServerSupabase, ws: Workspace): Promise<string[]> {
  const { data, error } = await supabase.from("sales_prospects").select("company_name").eq("organization_id", ws.organization.id).limit(5000);
  if (error) throw toServiceError(error, "check existing prospects");
  return data.map((r) => r.company_name);
}

/** Adds imported rows, skipping names already in the pipeline. */
export async function importProspects(supabase: ServerSupabase, ws: Workspace, rows: ProspectImportRow[]) {
  const known = new Set((await existingNames(supabase, ws)).map((n) => n.toLowerCase().trim()));
  const fresh = rows.filter((r) => {
    const k = r.company_name.toLowerCase().trim();
    if (known.has(k)) return false;
    known.add(k);
    return true;
  });
  if (!fresh.length) return { added: 0, skipped: rows.length };
  const { data, error } = await supabase
    .from("sales_prospects")
    .insert(fresh.map((r) => ({ ...r, organization_id: ws.organization.id, source: "import" as const, created_by: ws.user.id })))
    .select("id");
  if (error) throw toServiceError(error, "import the prospects");
  await Promise.all(data.map((r) => logSalesActivity(supabase, ws, r.id, "created", "Imported from a file")));
  return { added: data.length, skipped: rows.length - data.length };
}

export async function suggestProspects(supabase: ServerSupabase, ws: Workspace, input: FindBrandsInput) {
  const known = await existingNames(supabase, ws);
  try {
    return await withAiUsage({ supabase, ws, brandId: null, agent: "sales" }, () => findBrandsOnWeb(input, known));
  } catch (err) {
    console.error("[sales find brands]", err);
    throw new ServiceError(describeClaudeError(err));
  }
}

export async function addSuggestedProspects(supabase: ServerSupabase, ws: Workspace, prospects: SuggestedProspect[]) {
  const known = new Set((await existingNames(supabase, ws)).map((n) => n.toLowerCase().trim()));
  const fresh = prospects.filter((p) => !known.has(p.company_name.toLowerCase().trim()));
  if (!fresh.length) return { added: 0, skipped: prospects.length };
  const { data, error } = await supabase
    .from("sales_prospects")
    .insert(
      fresh.map((p) => ({
        organization_id: ws.organization.id,
        company_name: p.company_name,
        website_url: p.website_url,
        category: p.category,
        city: p.city,
        source: "ai_research" as const,
        source_note: p.why.slice(0, 2000),
        source_urls: p.source_urls,
        created_by: ws.user.id,
      })),
    )
    .select("id");
  if (error) throw toServiceError(error, "add the brands");
  await Promise.all(data.map((r) => logSalesActivity(supabase, ws, r.id, "created", "Suggested by Claude's web research (estimate)")));
  return { added: data.length, skipped: prospects.length - data.length };
}

async function loadEmails(supabase: ServerSupabase, ws: Workspace, prospectId: string) {
  const { data, error } = await supabase
    .from("sales_emails")
    .select("id, step, status, wait_days, sent_on, due_on")
    .eq("organization_id", ws.organization.id)
    .eq("prospect_id", prospectId)
    .order("step");
  if (error) throw toServiceError(error, "load the emails");
  return data;
}

/** Puts the due date on the next draft and on the prospect after an email is sent or skipped. */
async function rescheduleFollowUp(supabase: ServerSupabase, ws: Workspace, prospectId: string) {
  const emails = await loadEmails(supabase, ws, prospectId);
  const next = nextFollowUp(emails, todayInIndia());
  if (next) {
    const { error } = await supabase
      .from("sales_emails")
      .update({ due_on: next.due_on, updated_at: new Date().toISOString() })
      .eq("organization_id", ws.organization.id)
      .eq("prospect_id", prospectId)
      .eq("step", next.step);
    if (error) throw toServiceError(error, "schedule the follow-up");
  }
  const { error } = await supabase
    .from("sales_prospects")
    .update({ next_follow_up_on: next?.due_on ?? null, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", prospectId);
  if (error) throw toServiceError(error, "schedule the follow-up");
  return next;
}

export async function updatePipeline(supabase: ServerSupabase, ws: Workspace, input: PipelineUpdate) {
  const { data: current, error: loadError } = await supabase
    .from("sales_prospects")
    .select("stage, next_follow_up_on, company_name")
    .eq("organization_id", ws.organization.id)
    .eq("id", input.id)
    .maybeSingle();
  if (loadError) throw toServiceError(loadError, "load the prospect");
  if (!current) throw new ServiceError("That prospect was not found.");

  const answered = ANSWERED_STAGES.includes(input.stage) && !ANSWERED_STAGES.includes(current.stage);
  const { error } = await supabase
    .from("sales_prospects")
    .update({ stage: input.stage, next_follow_up_on: input.next_follow_up_on, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", input.id);
  if (error) throw toServiceError(error, "save the stage");

  // Once a prospect has answered, the follow-up emails written in advance are not sent.
  if (answered) {
    const { error: skipError } = await supabase
      .from("sales_emails")
      .update({ status: "skipped", due_on: null, updated_at: new Date().toISOString() })
      .eq("organization_id", ws.organization.id)
      .eq("prospect_id", input.id)
      .eq("status", "draft")
      .gt("step", 1);
    if (skipError) throw toServiceError(skipError, "stop the follow-ups");
  }
  if (current.stage !== input.stage)
    await logSalesActivity(supabase, ws, input.id, "stage", `Stage: ${SALES_STAGE_LABELS[current.stage]} → ${SALES_STAGE_LABELS[input.stage]}`);
  if (current.next_follow_up_on !== input.next_follow_up_on)
    await logSalesActivity(supabase, ws, input.id, "follow_up", input.next_follow_up_on ? `Next follow-up set for ${input.next_follow_up_on}` : "Next follow-up cleared");
  return { companyName: current.company_name, stoppedFollowUps: answered };
}

export async function addActivity(supabase: ServerSupabase, ws: Workspace, prospectId: string, kind: SalesActivityKind, summary: string) {
  const { data, error } = await supabase.from("sales_prospects").select("id").eq("organization_id", ws.organization.id).eq("id", prospectId).maybeSingle();
  if (error) throw toServiceError(error, "load the prospect");
  if (!data) throw new ServiceError("That prospect was not found.");
  const { error: insertError } = await supabase
    .from("sales_activities")
    .insert({ organization_id: ws.organization.id, prospect_id: prospectId, kind, summary, created_by: ws.user.id });
  if (insertError) throw toServiceError(insertError, "save the note");
  await supabase.from("sales_prospects").update({ updated_at: new Date().toISOString() }).eq("organization_id", ws.organization.id).eq("id", prospectId);
}

// ---------------------------------------------------------------------------
// Online presence check and personalised audit
// ---------------------------------------------------------------------------

/**
 * Moves the prospect's audit to "running", unless one is already running
 * (and not stalled). Returns the prospect, or throws.
 */
export async function claimProspectAudit(supabase: ServerSupabase, ws: Workspace, id: string) {
  const staleBefore = new Date(Date.now() - STALE_RUN_MS).toISOString();
  const { data, error } = await supabase
    .from("sales_prospects")
    .update({ audit_status: "running", audit_started_at: new Date().toISOString(), audit_error: null })
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .not("website_url", "is", null)
    .or(`audit_status.neq.running,audit_started_at.lt."${staleBefore}",audit_started_at.is.null`)
    .select("id, company_name")
    .maybeSingle();
  if (error) throw toServiceError(error, "start the audit");
  if (!data) throw new ServiceError("An audit is already running for this prospect, or it has no website.");
  return data;
}

/** Saves the "no website" presence for a prospect without a website. */
export async function markNoWebsite(supabase: ServerSupabase, ws: Workspace, id: string) {
  const presence = measurePresence(null, null);
  const { data, error } = await supabase
    .from("sales_prospects")
    .update({ presence: presence as unknown as Json, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .is("website_url", null)
    .select("id")
    .maybeSingle();
  if (error) throw toServiceError(error, "save the presence check");
  if (!data) throw new ServiceError("That prospect was not found.");
  await logSalesActivity(supabase, ws, id, "audit", "Presence check: no website");
}

/**
 * Checks the website and online presence, then (when Claude is set up)
 * writes the personalised audit with the Brand Health Audit engine.
 * Runs after the response is sent. Never throws.
 */
export async function runProspectAudit(supabase: ServerSupabase, ws: Workspace, id: string, config: AuditEngineConfig | null) {
  const done = (fields: Database["public"]["Tables"]["sales_prospects"]["Update"]) =>
    supabase
      .from("sales_prospects")
      .update({ ...(fields as object), audit_completed_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("organization_id", ws.organization.id)
      .eq("id", id)
      .eq("audit_status", "running");
  try {
    const { data: p, error } = await supabase
      .from("sales_prospects")
      .select("company_name, website_url, category, stage, audit_status")
      .eq("organization_id", ws.organization.id)
      .eq("id", id)
      .maybeSingle();
    if (error) throw toServiceError(error, "load the prospect");
    if (!p || p.audit_status !== "running" || !p.website_url) return;

    let evidence;
    try {
      evidence = await collectSiteEvidence(p.website_url);
    } catch (err) {
      const reason = err instanceof FetchBlockedError ? err.message : "The website could not be opened.";
      await done({ audit_status: "failed", audit_error: reason.slice(0, 500), presence: measurePresence(p.website_url, null, new Date(), reason) as unknown as Json });
      await logSalesActivity(supabase, ws, id, "audit", `Website check failed: ${reason}`);
      return;
    }
    const presence = measurePresence(p.website_url, evidence);
    const nextStage: SalesStage = p.stage === "new" ? "researched" : p.stage;

    if (!config) {
      await done({ audit_status: "none", presence: presence as unknown as Json, stage: nextStage });
      await logSalesActivity(supabase, ws, id, "audit", `Presence check: ${presence.verdict.replaceAll("_", " ")}. The audit needs the Claude API key.`);
      return;
    }

    const pricing = analysePricing(evidence.websiteProducts, []);
    const websiteUrl = p.website_url;
    const { output } = await withAiUsage({ supabase, ws, brandId: null, agent: "sales" }, () => analyseBrand(config, {
      brand: { name: p.company_name, category: p.category ?? "Not given", country: "IN" },
      websiteUrl,
      auditType: "basic",
      evidence,
      catalogue: [],
      pricing,
      marketplace: null,
    }));
    const report: AuditReport = {
      ...output,
      version: 1,
      audit_type: "basic",
      models: { extraction: config.extractionModel, analysis: config.analysisModel },
      generated_at: new Date().toISOString(),
      evidence: {
        pages: evidence.pages.map((pg) => ({ url: pg.url, title: pg.title, status: pg.status })),
        website_products_found: evidence.websiteProducts.length,
        catalogue_products: 0,
        matched_products: 0,
        price_mismatches: 0,
        images_reviewed: evidence.images.length,
        shopify_catalog: evidence.shopifyCatalog,
      },
    };
    const score = overallScore(report.areas);
    await done({
      audit_status: "completed",
      audit: report as unknown as Json,
      audit_score: score,
      audit_model: config.analysisModel,
      presence: presence as unknown as Json,
      stage: nextStage,
    });
    await logSalesActivity(supabase, ws, id, "audit", `Personalised audit written${score !== null ? `: ${score}/100` : ""}`);
  } catch (err) {
    const message = err instanceof AuditAnalysisError || err instanceof ServiceError ? err.message : "The audit failed unexpectedly. Try again.";
    if (!(err instanceof AuditAnalysisError)) console.error("[sales audit]", err);
    await done({ audit_status: "failed", audit_error: message.slice(0, 500) });
    await logSalesActivity(supabase, ws, id, "audit", `Audit failed: ${message}`);
  }
}

// ---------------------------------------------------------------------------
// Emails
// ---------------------------------------------------------------------------

export async function draftEmails(supabase: ServerSupabase, ws: Workspace, input: DraftEmailsInput) {
  const data = await getProspect(supabase, ws, input.prospect_id);
  if (!data) throw new ServiceError("That prospect was not found.");
  const { prospect, emails } = data;
  if (emails.some((e) => e.status === "sent"))
    throw new ServiceError("An email was already sent to this prospect. Edit the remaining drafts instead of writing new ones.");

  const audit = parseProspectAudit(prospect.audit);
  const presence = parsePresence(prospect.presence);
  const payload = {
    brand: { name: prospect.company_name, website: prospect.website_url, category: prospect.category, city: prospect.city },
    contact: { name: prospect.contact_name, role: prospect.contact_role },
    why_on_our_list: prospect.source_note,
    team_notes: prospect.notes,
    online_presence: presence
      ? {
          verdict: presence.verdict,
          has_online_store: presence.has_online_store,
          products_with_price_on_website: presence.products_with_price,
          marketplaces_linked_from_website: presence.marketplace_links,
          social_links: presence.social_links,
        }
      : "not checked",
    audit: audit
      ? {
          overall_score: prospect.audit_score,
          summary: audit.summary,
          areas: Object.fromEntries(
            Object.entries(audit.areas).map(([k, a]) => [k, { score: a.score, summary: a.summary, top_findings: a.findings.slice(0, 2).map((f) => ({ title: f.title, evidence: f.evidence })) }]),
          ),
          top_actions: audit.top_actions.slice(0, 5).map((t) => t.title),
        }
      : "no audit yet",
    sender: { name: input.sender_name, role: input.sender_role },
    extra_instructions: input.extra,
  };

  let result;
  try {
    result = await withAiUsage({ supabase, ws, brandId: null, agent: "sales" }, () => writeSalesEmails(payload, input.follow_ups));
  } catch (err) {
    console.error("[sales emails]", err);
    throw new ServiceError(describeClaudeError(err));
  }

  const { error: delError } = await supabase
    .from("sales_emails")
    .delete()
    .eq("organization_id", ws.organization.id)
    .eq("prospect_id", prospect.id)
    .neq("status", "sent");
  if (delError) throw toServiceError(delError, "replace the drafts");
  const today = todayInIndia();
  const { error } = await supabase.from("sales_emails").insert(
    result.emails.map((e) => ({
      organization_id: ws.organization.id,
      prospect_id: prospect.id,
      step: e.step,
      subject: e.subject,
      body: e.body,
      wait_days: e.wait_days,
      due_on: e.step === 1 ? today : null,
      ai_model: result.model.slice(0, 80),
      created_by: ws.user.id,
    })),
  );
  if (error) throw toServiceError(error, "save the drafts");
  await supabase
    .from("sales_prospects")
    .update({ next_follow_up_on: prospect.next_follow_up_on ?? today, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", prospect.id);
  await logSalesActivity(supabase, ws, prospect.id, "email", `Claude drafted ${result.emails.length} email${result.emails.length === 1 ? "" : "s"}`);
  return { count: result.emails.length };
}

async function loadEmail(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase
    .from("sales_emails")
    .select("id, prospect_id, step, status, subject")
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the email");
  if (!data) throw new ServiceError("That email was not found.");
  return data;
}

export async function updateEmail(supabase: ServerSupabase, ws: Workspace, input: { id: string; subject: string; body: string; wait_days: number }) {
  const email = await loadEmail(supabase, ws, input.id);
  if (email.status === "sent") throw new ServiceError("This email was already sent, so it can't be changed.");
  const { error } = await supabase
    .from("sales_emails")
    .update({ subject: input.subject, body: input.body, wait_days: email.step === 1 ? 0 : input.wait_days, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", input.id);
  if (error) throw toServiceError(error, "save the email");
  await rescheduleFollowUp(supabase, ws, email.prospect_id);
  return email.prospect_id;
}

export async function markEmailSent(supabase: ServerSupabase, ws: Workspace, id: string, sentOn: string) {
  const email = await loadEmail(supabase, ws, id);
  if (email.status === "sent") throw new ServiceError("This email is already marked as sent.");
  const { error } = await supabase
    .from("sales_emails")
    .update({ status: "sent", sent_on: sentOn, due_on: null, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", id);
  if (error) throw toServiceError(error, "mark the email as sent");

  const { data: p, error: pError } = await supabase
    .from("sales_prospects")
    .select("stage, last_contacted_on")
    .eq("organization_id", ws.organization.id)
    .eq("id", email.prospect_id)
    .maybeSingle();
  if (pError) throw toServiceError(pError, "update the prospect");
  if (p) {
    const { error: upError } = await supabase
      .from("sales_prospects")
      .update({
        stage: p.stage === "new" || p.stage === "researched" ? "contacted" : p.stage,
        last_contacted_on: !p.last_contacted_on || p.last_contacted_on < sentOn ? sentOn : p.last_contacted_on,
      })
      .eq("organization_id", ws.organization.id)
      .eq("id", email.prospect_id);
    if (upError) throw toServiceError(upError, "update the prospect");
  }
  await logSalesActivity(supabase, ws, email.prospect_id, "email", `${email.step === 1 ? "First email" : `Follow-up ${email.step - 1}`} sent on ${sentOn}: "${email.subject}"`);
  const next = await rescheduleFollowUp(supabase, ws, email.prospect_id);
  return { prospectId: email.prospect_id, next };
}

export async function skipEmail(supabase: ServerSupabase, ws: Workspace, id: string) {
  const email = await loadEmail(supabase, ws, id);
  if (email.status !== "draft") throw new ServiceError("Only drafts can be skipped.");
  const { error } = await supabase
    .from("sales_emails")
    .update({ status: "skipped", due_on: null, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", id);
  if (error) throw toServiceError(error, "skip the email");
  await logSalesActivity(supabase, ws, email.prospect_id, "follow_up", `${email.step === 1 ? "First email" : `Follow-up ${email.step - 1}`} skipped`);
  await rescheduleFollowUp(supabase, ws, email.prospect_id);
  return email.prospect_id;
}

// ---------------------------------------------------------------------------
// Won: add as a brand
// ---------------------------------------------------------------------------

export async function convertToBrand(supabase: ServerSupabase, ws: Workspace, id: string, category: string) {
  const { data: p, error } = await supabase.from("sales_prospects").select("*").eq("organization_id", ws.organization.id).eq("id", id).maybeSingle();
  if (error) throw toServiceError(error, "load the prospect");
  if (!p) throw new ServiceError("That prospect was not found.");
  if (p.brand_id) {
    const { data: existing } = await supabase.from("brands").select("id").eq("organization_id", ws.organization.id).eq("id", p.brand_id).maybeSingle();
    if (existing) throw new ServiceError("This prospect was already added as a brand.");
  }
  const parsed = brandInputSchema.safeParse({
    name: p.company_name,
    website_url: p.website_url ?? undefined,
    category,
    country: "IN",
    contact_name: p.contact_name ?? "",
    contact_email: p.contact_email ?? "",
    contact_phone: p.contact_phone && /^\+?[0-9][0-9\s-]{6,18}$/.test(p.contact_phone) ? p.contact_phone : "",
    onboarding_status: "not_started",
    notes: `Won through the sales pipeline.${p.notes ? ` ${p.notes}` : ""}`.slice(0, 2000),
  });
  if (!parsed.success) throw new ServiceError(parsed.error.issues[0]?.message ?? "The prospect's details can't be used for a brand. Edit them first.");
  const brand = await createBrand(supabase, ws, parsed.data);
  const { error: linkError } = await supabase
    .from("sales_prospects")
    .update({ brand_id: brand.id, stage: "won", next_follow_up_on: null, updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", id);
  if (linkError) throw toServiceError(linkError, "link the brand");
  await logSalesActivity(supabase, ws, id, "stage", `Won and added as the brand ${brand.name}`);
  return brand;
}
