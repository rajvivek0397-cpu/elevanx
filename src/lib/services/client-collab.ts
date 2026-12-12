import "server-only";
import { randomUUID } from "node:crypto";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import { MAX_UPLOAD_BYTES, storagePathFor } from "@/lib/domain/client-portal";
import { ServiceError, isSchemaError, toServiceError } from "./errors";

// Work shared between the agency and a brand's client users: client
// logins, documents, requests, approvals, plans and AI spend. Staff calls
// pass the Workspace; RLS checks every row either way.

export const FILES_BUCKET = "client-files";

async function ownBrand(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase.from("brands").select("id, name").eq("organization_id", ws.organization.id).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  if (!data) throw new ServiceError("Brand not found.");
  return data;
}

// ---------------------------------------------------------------------------
// Client logins
// ---------------------------------------------------------------------------

export async function listBrandClients(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const [members, invites] = await Promise.all([
    supabase.from("brand_members").select("user_id, email, role, created_at").eq("organization_id", ws.organization.id).eq("brand_id", brandId).order("created_at"),
    supabase.from("brand_invites").select("id, email, role, created_at").eq("organization_id", ws.organization.id).eq("brand_id", brandId).is("accepted_at", null).order("created_at"),
  ]);
  if (members.error) throw toServiceError(members.error, "load client logins");
  if (invites.error) throw toServiceError(invites.error, "load invites");
  return { members: members.data, invites: invites.data };
}

export async function inviteClient(supabase: ServerSupabase, ws: Workspace, input: { brandId: string; email: string; role: "client_admin" | "client_viewer" }) {
  await ownBrand(supabase, ws, input.brandId);
  const email = input.email.trim().toLowerCase();
  const { data: existing } = await supabase.from("brand_members").select("user_id").eq("brand_id", input.brandId).eq("email", email).maybeSingle();
  if (existing) throw new ServiceError("This person already has a login for this brand.");
  const { error } = await supabase.from("brand_invites").insert({ organization_id: ws.organization.id, brand_id: input.brandId, email, role: input.role, invited_by: ws.user.id });
  if (error) {
    if (error.code === "23505") throw new ServiceError("This email is already invited to this brand.");
    throw toServiceError(error, "invite the client");
  }
}

export async function cancelInvite(supabase: ServerSupabase, ws: Workspace, inviteId: string) {
  const { error } = await supabase.from("brand_invites").delete().eq("organization_id", ws.organization.id).eq("id", inviteId);
  if (error) throw toServiceError(error, "cancel the invite");
}

export async function removeClient(supabase: ServerSupabase, ws: Workspace, brandId: string, userId: string) {
  const { error } = await supabase.from("brand_members").delete().eq("organization_id", ws.organization.id).eq("brand_id", brandId).eq("user_id", userId);
  if (error) throw toServiceError(error, "remove the login");
  // An accepted invite would otherwise be gone too; a fresh invite is needed to come back.
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export type UploadInput = {
  organizationId: string;
  brandId: string;
  userId: string;
  side: "agency" | "client";
  file: File;
  category: string;
  note: string | null;
};

/** Stores the file in the brand's folder, then records it. Storage RLS checks the folder. */
export async function uploadBrandFile(supabase: ServerSupabase, input: UploadInput) {
  const { file } = input;
  if (!file || file.size === 0) throw new ServiceError("Choose a file to upload.");
  if (file.size > MAX_UPLOAD_BYTES) throw new ServiceError("Files can be up to 20 MB.");
  const fileName = (file.name || "file").slice(0, 255);
  const path = storagePathFor(input.brandId, fileName, randomUUID());
  const put = await supabase.storage.from(FILES_BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
  if (put.error) {
    console.error("[upload file]", put.error.message);
    if (/bucket not found/i.test(put.error.message)) throw new ServiceError("File storage isn't set up yet. Run the client portal database update.");
    throw new ServiceError("The file could not be uploaded. Please try again.");
  }
  const { data, error } = await supabase
    .from("uploaded_files")
    .insert({
      organization_id: input.organizationId,
      brand_id: input.brandId,
      file_name: fileName,
      storage_path: path,
      mime_type: file.type ? file.type.slice(0, 120) : null,
      size_bytes: file.size,
      category: input.category,
      note: input.note,
      uploaded_side: input.side,
      uploaded_by: input.userId,
    })
    .select("id")
    .single();
  if (error) {
    await supabase.storage.from(FILES_BUCKET).remove([path]);
    throw toServiceError(error, "save the file");
  }
  return data.id;
}

export async function deleteBrandFile(supabase: ServerSupabase, ws: Workspace, fileId: string) {
  const { data, error } = await supabase.from("uploaded_files").select("storage_path").eq("organization_id", ws.organization.id).eq("id", fileId).maybeSingle();
  if (error) throw toServiceError(error, "load the file");
  if (!data) throw new ServiceError("File not found.");
  const removed = await supabase.storage.from(FILES_BUCKET).remove([data.storage_path]);
  if (removed.error) console.error("[delete file]", removed.error.message);
  const del = await supabase.from("uploaded_files").delete().eq("organization_id", ws.organization.id).eq("id", fileId);
  if (del.error) throw toServiceError(del.error, "delete the file");
}

/** A link that opens the file for 2 minutes, or null when the caller can't see it. */
export async function signedFileUrl(supabase: ServerSupabase, fileId: string) {
  const { data, error } = await supabase.from("uploaded_files").select("storage_path, file_name").eq("id", fileId).maybeSingle();
  if (error || !data) return null;
  const signed = await supabase.storage.from(FILES_BUCKET).createSignedUrl(data.storage_path, 120, { download: data.file_name });
  if (signed.error) {
    console.error("[file link]", signed.error.message);
    return null;
  }
  return signed.data.signedUrl;
}

export async function listBrandFiles(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase
    .from("uploaded_files")
    .select("id, file_name, category, size_bytes, note, uploaded_side, created_at")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw toServiceError(error, "load documents");
  return data;
}

// ---------------------------------------------------------------------------
// Requests and approvals
// ---------------------------------------------------------------------------

export async function listOrgRequests(supabase: ServerSupabase, ws: Workspace, opts: { brandId?: string; openOnly?: boolean } = {}) {
  let q = supabase
    .from("client_requests")
    .select("id, brand_id, title, details, category, status, response, raised_by, client_answer, answered_at, created_at, resolved_at, brands ( name )")
    .eq("organization_id", ws.organization.id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (opts.brandId) q = q.eq("brand_id", opts.brandId);
  if (opts.openOnly) q = q.in("status", ["open", "in_progress"]);
  const { data, error } = await q;
  if (error) throw toServiceError(error, "load client requests");
  return data;
}

export async function updateRequest(supabase: ServerSupabase, ws: Workspace, input: { id: string; status: "open" | "in_progress" | "done" | "declined"; response: string | null }) {
  const closed = input.status === "done" || input.status === "declined";
  const { error } = await supabase
    .from("client_requests")
    .update({ status: input.status, response: input.response, updated_at: new Date().toISOString(), resolved_at: closed ? new Date().toISOString() : null })
    .eq("organization_id", ws.organization.id)
    .eq("id", input.id);
  if (error) throw toServiceError(error, "update the request");
}

export async function createRequest(supabase: ServerSupabase, input: { organizationId: string; brandId: string; userId: string; title: string; details: string | null; category: string }) {
  const { error } = await supabase.from("client_requests").insert({
    organization_id: input.organizationId,
    brand_id: input.brandId,
    title: input.title,
    details: input.details,
    category: input.category,
    created_by: input.userId,
  });
  if (error) throw toServiceError(error, "send the request");
}

export async function listOrgApprovals(supabase: ServerSupabase, ws: Workspace, opts: { brandId?: string; status?: string } = {}) {
  let q = supabase
    .from("approvals")
    .select("id, brand_id, title, kind, content, file_id, status, client_comment, decided_at, created_at, brands ( name ), uploaded_files ( id, file_name )")
    .eq("organization_id", ws.organization.id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (opts.brandId) q = q.eq("brand_id", opts.brandId);
  if (opts.status) q = q.eq("status", opts.status as "pending");
  const { data, error } = await q;
  if (error) throw toServiceError(error, "load approvals");
  return data;
}

export async function createApproval(supabase: ServerSupabase, ws: Workspace, input: { brandId: string; title: string; kind: string; content: string | null; fileId: string | null }) {
  await ownBrand(supabase, ws, input.brandId);
  const { error } = await supabase.from("approvals").insert({
    organization_id: ws.organization.id,
    brand_id: input.brandId,
    title: input.title,
    kind: input.kind,
    content: input.content,
    file_id: input.fileId,
    requested_by: ws.user.id,
  });
  if (error) throw toServiceError(error, "send for approval");
}

export async function withdrawApproval(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { error } = await supabase
    .from("approvals")
    .update({ status: "withdrawn", updated_at: new Date().toISOString() })
    .eq("organization_id", ws.organization.id)
    .eq("id", id)
    .eq("status", "pending");
  if (error) throw toServiceError(error, "withdraw the approval");
}

/** A brand's client_admin answers a request ElevanX raised (for example missing product details). */
export async function answerRequest(supabase: ServerSupabase, input: { id: string; answer: string }) {
  const { error } = await supabase.rpc("answer_client_request", { request: input.id, answer: input.answer });
  if (error) {
    if (error.code === "42501") throw new ServiceError("This request was already closed or is no longer available.");
    if (error.code === "22023") throw new ServiceError(error.message);
    if (error.code === "PGRST202" || /function .*answer_client_request/i.test(error.message)) throw new ServiceError("Answering isn't set up yet. Ask your account manager to run the latest database update.");
    throw toServiceError(error, "send your answer");
  }
}

export async function decideApproval(supabase: ServerSupabase, input: { id: string; decision: "approved" | "changes_requested"; comment: string | null }) {
  const { error } = await supabase.rpc("decide_approval", { approval: input.id, decision: input.decision, comment: input.comment });
  if (error) {
    if (error.code === "42501") throw new ServiceError("This item was already decided or is no longer available.");
    if (error.code === "22023") throw new ServiceError(error.message);
    throw toServiceError(error, "save your decision");
  }
}

// ---------------------------------------------------------------------------
// Subscriptions
// ---------------------------------------------------------------------------

export type SubscriptionInput = {
  brandId: string;
  plan_name: string;
  services: string[];
  monthly_fee: number;
  billing_cycle: "monthly" | "quarterly" | "yearly";
  status: "trial" | "active" | "paused" | "cancelled";
  started_on: string;
  renews_on: string | null;
  ai_budget_usd: number | null;
  notes: string | null;
};

export async function getBrandSubscription(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("organization_id", ws.organization.id)
    .eq("brand_id", brandId)
    .neq("status", "cancelled")
    .maybeSingle();
  if (error) throw toServiceError(error, "load the plan");
  return data;
}

export async function saveSubscription(supabase: ServerSupabase, ws: Workspace, input: SubscriptionInput) {
  await ownBrand(supabase, ws, input.brandId);
  const { brandId, ...fields } = input;
  const current = await getBrandSubscription(supabase, ws, brandId);
  if (current) {
    const { error } = await supabase
      .from("subscriptions")
      .update({ ...fields, updated_at: new Date().toISOString() })
      .eq("organization_id", ws.organization.id)
      .eq("id", current.id);
    if (error) throw toServiceError(error, "save the plan");
    return;
  }
  const { error } = await supabase.from("subscriptions").insert({ organization_id: ws.organization.id, brand_id: brandId, created_by: ws.user.id, ...fields });
  if (error) throw toServiceError(error, "save the plan");
}

// ---------------------------------------------------------------------------
// Command centre
// ---------------------------------------------------------------------------

function monthStart(offset = 0) {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)).toISOString();
}

/** Every brand with its plan, client logins, open requests, pending approvals and AI spend this month. */
export async function getCommandCentre(supabase: ServerSupabase, ws: Workspace) {
  const org = ws.organization.id;
  const [brands, subs, members, invites, requests, approvals, tasks, usage] = await Promise.all([
    supabase.from("brands").select("id, name, category, onboarding_status").eq("organization_id", org).order("name").limit(500),
    supabase.from("subscriptions").select("brand_id, plan_name, services, monthly_fee, status, renews_on, ai_budget_usd").eq("organization_id", org).neq("status", "cancelled").limit(1000),
    supabase.from("brand_members").select("brand_id").eq("organization_id", org).limit(5000),
    supabase.from("brand_invites").select("brand_id").eq("organization_id", org).is("accepted_at", null).limit(5000),
    supabase.from("client_requests").select("brand_id").eq("organization_id", org).in("status", ["open", "in_progress"]).limit(5000),
    supabase.from("approvals").select("brand_id").eq("organization_id", org).eq("status", "pending").limit(5000),
    supabase.from("tasks").select("brand_id").eq("organization_id", org).neq("status", "done").limit(5000),
    supabase.from("usage_logs").select("brand_id, cost_usd").eq("organization_id", org).gte("created_at", monthStart()).limit(50_000),
  ]);
  // Returns & RTO numbers are optional: an older database without that update still shows the rest.
  const returnsSummary = await supabase.from("returns_brand_summary").select("brand_id, shipped_units, customer_return_units, rto_units").eq("organization_id", org).limit(1000);
  if (returnsSummary.error && !isSchemaError(returnsSummary.error)) throw toServiceError(returnsSummary.error, "load the returns summary");
  const returnsBy = new Map((returnsSummary.data ?? []).map((r) => [r.brand_id, r]));
  for (const r of [brands, subs, members, invites, requests, approvals, tasks, usage]) {
    if (r.error) {
      if (isSchemaError(r.error)) return null;
      throw toServiceError(r.error, "load the command centre");
    }
  }
  const count = (list: { brand_id: string | null }[] | null) => {
    const m = new Map<string, number>();
    for (const x of list ?? []) if (x.brand_id) m.set(x.brand_id, (m.get(x.brand_id) ?? 0) + 1);
    return m;
  };
  const memberCount = count(members.data);
  const inviteCount = count(invites.data);
  const requestCount = count(requests.data);
  const approvalCount = count(approvals.data);
  const taskCount = count(tasks.data);
  const spend = new Map<string, number>();
  let agencySpend = 0;
  for (const u of usage.data ?? []) {
    const c = Number(u.cost_usd);
    if (u.brand_id) spend.set(u.brand_id, (spend.get(u.brand_id) ?? 0) + c);
    else agencySpend += c;
  }
  const subByBrand = new Map((subs.data ?? []).map((s) => [s.brand_id, s]));
  const rows = (brands.data ?? []).map((b) => {
    const sub = subByBrand.get(b.id) ?? null;
    return {
      ...b,
      plan: sub ? { name: sub.plan_name, status: sub.status, monthlyFee: Number(sub.monthly_fee), renewsOn: sub.renews_on, services: sub.services, aiBudgetUsd: sub.ai_budget_usd === null ? null : Number(sub.ai_budget_usd) } : null,
      clientLogins: memberCount.get(b.id) ?? 0,
      pendingInvites: inviteCount.get(b.id) ?? 0,
      openRequests: requestCount.get(b.id) ?? 0,
      pendingApprovals: approvalCount.get(b.id) ?? 0,
      openTasks: taskCount.get(b.id) ?? 0,
      aiSpendUsd: spend.get(b.id) ?? 0,
      returns: (() => {
        const r = returnsBy.get(b.id);
        if (!r) return null;
        const shipped = Number(r.shipped_units);
        const rate = (n: number) => (shipped > 0 ? Math.round((n / shipped) * 1000) / 10 : null);
        return { shipped, customerReturnRatePct: rate(Number(r.customer_return_units)), rtoRatePct: rate(Number(r.rto_units)) };
      })(),
    };
  });
  return {
    brands: rows,
    totals: {
      monthlyRevenue: rows.reduce((n, r) => n + (r.plan && r.plan.status === "active" ? r.plan.monthlyFee : 0), 0),
      activePlans: rows.filter((r) => r.plan?.status === "active").length,
      openRequests: rows.reduce((n, r) => n + r.openRequests, 0),
      pendingApprovals: rows.reduce((n, r) => n + r.pendingApprovals, 0),
      openTasks: (tasks.data ?? []).length,
      aiSpendUsd: [...spend.values()].reduce((n, v) => n + v, 0) + agencySpend,
      agencySpendUsd: agencySpend,
    },
  };
}

/** AI spend for this month and last month, by brand and by agent. */
export async function getAiSpend(supabase: ServerSupabase, ws: Workspace) {
  const org = ws.organization.id;
  const from = monthStart(-1);
  const thisMonth = monthStart();
  const [usage, brands] = await Promise.all([
    supabase.from("usage_logs").select("brand_id, agent, model, input_tokens, output_tokens, web_searches, cost_usd, created_at").eq("organization_id", org).gte("created_at", from).limit(50_000),
    supabase.from("brands").select("id, name").eq("organization_id", org).limit(1000),
  ]);
  if (usage.error) {
    if (isSchemaError(usage.error)) return null;
    throw toServiceError(usage.error, "load AI usage");
  }
  if (brands.error) throw toServiceError(brands.error, "load brands");
  const names = new Map((brands.data ?? []).map((b) => [b.id, b.name]));
  type Bucket = { thisMonth: number; lastMonth: number; calls: number; tokens: number };
  const blank = (): Bucket => ({ thisMonth: 0, lastMonth: 0, calls: 0, tokens: 0 });
  const byBrand = new Map<string, Bucket>();
  const byAgent = new Map<string, Bucket>();
  const total = blank();
  for (const u of usage.data ?? []) {
    const cost = Number(u.cost_usd);
    const current = u.created_at >= thisMonth;
    const bk = u.brand_id ?? "agency";
    const b = byBrand.get(bk) ?? blank();
    const a = byAgent.get(u.agent) ?? blank();
    byBrand.set(bk, b);
    byAgent.set(u.agent, a);
    for (const x of [b, a, total]) {
      if (current) {
        x.thisMonth += cost;
        x.calls += 1;
        x.tokens += u.input_tokens + u.output_tokens;
      } else x.lastMonth += cost;
    }
  }
  return {
    total,
    byBrand: [...byBrand.entries()]
      .map(([id, v]) => ({ id, name: id === "agency" ? "Agency work (prospecting, no brand)" : (names.get(id) ?? "Deleted brand"), ...v }))
      .sort((a, b) => b.thisMonth - a.thisMonth),
    byAgent: [...byAgent.entries()].map(([agent, v]) => ({ agent, ...v })).sort((a, b) => b.thisMonth - a.thisMonth),
  };
}
