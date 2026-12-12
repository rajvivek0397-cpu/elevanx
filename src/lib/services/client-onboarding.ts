import "server-only";
import { withAiUsage } from "@/lib/ai/usage";
import { createHash } from "node:crypto";
import type { PostgrestError } from "@supabase/supabase-js";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import type { Enums, Json, TablesUpdate } from "@/types/database";
import {
  ACCOUNT_STATUSES,
  BUSINESS_TYPES,
  buildChecklist,
  EMPTY_PROFILE,
  FULFILMENT_OPTIONS,
  ONBOARDING_MARKETPLACES,
  onboardingProgress,
  onboardingTaskTitles,
  outstandingRequests,
  SKIPPABLE_ITEMS,
  TASK_PREFIX,
  TEAM_ACCESS,
  TRADEMARK_STATUSES,
  type ChecklistItem,
  type MarketplaceAccount,
  type OnboardingContact,
  type OnboardingInputs,
  type OnboardingMarketplace,
  type OnboardingProfile,
} from "@/lib/domain/client-onboarding";
import { defaultMarketplaces } from "@/lib/domain/market-research";
import type { MarketplaceAccountInput, OnboardingProfileInput } from "@/lib/validation/client-onboarding";
import { describeClaudeError, isClaudeConfigured } from "@/lib/ai/claude";
import { clientRequestSchema, PROMPT_VERSION, writeClientRequest, type ClientRequest } from "@/lib/ai/client-onboarding";
import { ServiceError, toServiceError } from "./errors";

const pick = <T extends string>(values: readonly T[], v: string | null): T | null => (v !== null && (values as readonly string[]).includes(v) ? (v as T) : null);

function check<T extends { error: PostgrestError | null }>(results: T[], context: string) {
  for (const r of results) if (r.error) throw toServiceError(r.error, context);
}

function readContacts(value: Json): OnboardingContact[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((c) => {
    if (!c || typeof c !== "object" || Array.isArray(c)) return [];
    const o = c as Record<string, Json | undefined>;
    const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string) : null);
    const name = s("name");
    return name ? [{ role: s("role") ?? "", name, email: s("email"), phone: s("phone") }] : [];
  });
}

type Loaded = {
  inputs: OnboardingInputs;
  checklist: ChecklistItem[];
  progress: number;
  brandStatus: Enums<"onboarding_status">;
  hasProfile: boolean;
  savedTargets: boolean;
  request: { content: ClientRequest; model: string | null; updatedAt: string; stale: boolean } | null;
  requestHash: string;
};

/** Everything the onboarding page needs for one brand, from the onboarding tables and the other agents' tables. */
export async function loadBrandOnboarding(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<Loaded | null> {
  const org = ws.organization.id;
  const { data: brand, error } = await supabase
    .from("brands")
    .select("id, name, category, website_url, contact_name, contact_email, contact_phone, onboarding_status")
    .eq("organization_id", org)
    .eq("id", brandId)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  if (!brand) return null;

  const byBrand = <Q extends { eq: (c: string, v: string) => Q }>(q: Q) => q.eq("organization_id", org).eq("brand_id", brandId);
  const [profileRes, accountsRes, researchRes, runRes, productsRes, imagesRes, reportsRes, costsRes, stockRes, salesRes] = await Promise.all([
    byBrand(supabase.from("client_onboarding_profiles").select("*")).maybeSingle(),
    byBrand(supabase.from("brand_marketplace_accounts").select("id, marketplace, status, seller_id, store_name, contact_name, contact_email, contact_phone, team_access, notes")).order("created_at"),
    byBrand(supabase.from("market_research_profiles").select("target_marketplaces")).maybeSingle(),
    byBrand(supabase.from("product_intelligence_runs").select("id, file_name, sku_count, created_at")).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    byBrand(supabase.from("products").select("id", { count: "exact", head: true })),
    byBrand(supabase.from("creative_images").select("sku")).limit(5000),
    byBrand(supabase.from("marketplace_report_uploads").select("kind")).limit(5000),
    byBrand(supabase.from("pricing_costs").select("sku", { count: "exact", head: true })),
    byBrand(supabase.from("inventory_uploads").select("id", { count: "exact", head: true })).eq("kind", "stock"),
    byBrand(supabase.from("inventory_uploads").select("id", { count: "exact", head: true })).eq("kind", "sales"),
  ]);
  check([profileRes, accountsRes, researchRes, runRes, productsRes, imagesRes, reportsRes, costsRes, stockRes, salesRes], "load the onboarding checklist");

  let skuSheet: OnboardingInputs["skuSheet"] = null;
  if (runRes.data) {
    const { data: items, error: itemsError } = await supabase
      .from("product_intelligence_items")
      .select("missing")
      .eq("organization_id", org)
      .eq("run_id", runRes.data.id)
      .limit(1000);
    if (itemsError) throw toServiceError(itemsError, "load the SKU sheet");
    const rows = items ?? [];
    const without = (k: string) => rows.filter((r) => !r.missing.includes(k)).length;
    skuSheet = {
      fileName: runRes.data.file_name,
      skuCount: runRes.data.sku_count,
      withDescription: without("description"),
      withBullets: without("bullets"),
      withPrice: rows.filter((r) => !r.missing.includes("mrp") && !r.missing.includes("selling_price")).length,
      uploadedAt: runRes.data.created_at,
    };
  }

  const p = profileRes.data;
  const profile: OnboardingProfile = p
    ? {
        legal_name: p.legal_name,
        business_type: pick(BUSINESS_TYPES, p.business_type),
        gstin: p.gstin,
        registered_address: p.registered_address,
        trademark_status: pick(TRADEMARK_STATUSES, p.trademark_status),
        trademark_number: p.trademark_number,
        brand_story: p.brand_story,
        target_customer: p.target_customer,
        usp: p.usp,
        fulfilment: pick(FULFILMENT_OPTIONS, p.fulfilment),
        warehouse_city: p.warehouse_city,
        contacts: readContacts(p.contacts),
        not_needed: p.not_needed.filter((k): k is (typeof SKIPPABLE_ITEMS)[number] => (SKIPPABLE_ITEMS as readonly string[]).includes(k)),
        workspace_created_at: p.workspace_created_at,
      }
    : EMPTY_PROFILE;

  const accounts: MarketplaceAccount[] = (accountsRes.data ?? []).flatMap((a) => {
    const marketplace = pick(ONBOARDING_MARKETPLACES, a.marketplace);
    if (!marketplace) return [];
    return [{ ...a, marketplace, status: pick(ACCOUNT_STATUSES, a.status) ?? "not_started", team_access: pick(TEAM_ACCESS, a.team_access) ?? "none" }];
  });

  const savedTargets = Boolean(researchRes.data);
  const targetMarketplaces: OnboardingMarketplace[] = researchRes.data
    ? researchRes.data.target_marketplaces.flatMap((m) => {
        const v = pick(ONBOARDING_MARKETPLACES, m);
        return v ? [v] : [];
      })
    : [];

  const images = imagesRes.data ?? [];
  const reports = reportsRes.data ?? [];
  const inputs: OnboardingInputs = {
    brand: {
      id: brand.id,
      name: brand.name,
      category: brand.category,
      website_url: brand.website_url,
      contact_name: brand.contact_name,
      contact_email: brand.contact_email,
      contact_phone: brand.contact_phone,
    },
    profile,
    targetMarketplaces,
    accounts,
    skuSheet,
    catalogueSkus: productsRes.count ?? 0,
    skusWithPhotos: new Set(images.map((i) => i.sku.toUpperCase())).size,
    photoCount: images.length,
    reports: { listings: reports.filter((r) => r.kind === "listings").length, sales: reports.filter((r) => r.kind === "sales").length },
    skusWithCost: costsRes.count ?? 0,
    stockUploads: stockRes.count ?? 0,
    salesUploads: salesRes.count ?? 0,
  };
  const checklist = buildChecklist(inputs);
  const requestHash = createHash("sha256")
    .update(JSON.stringify({ v: PROMPT_VERSION, p: requestPayload(inputs, checklist) }))
    .digest("hex");
  const parsed = p?.client_request ? clientRequestSchema.safeParse(p.client_request) : null;

  return {
    inputs,
    checklist,
    progress: onboardingProgress(checklist),
    brandStatus: brand.onboarding_status,
    hasProfile: Boolean(p),
    savedTargets,
    request:
      p && parsed?.success
        ? { content: parsed.data, model: p.request_model, updatedAt: p.updated_at, stale: p.request_inputs_hash !== requestHash }
        : null,
    requestHash,
  };
}

/** Brands with their onboarding progress, newest first. */
export async function listOnboardingBrands(supabase: ServerSupabase, ws: Workspace) {
  const { data, error } = await supabase
    .from("brands")
    .select("id")
    .eq("organization_id", ws.organization.id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw toServiceError(error, "load brands");
  const loaded = await Promise.all((data ?? []).map((b) => loadBrandOnboarding(supabase, ws, b.id)));
  return loaded.flatMap((l) =>
    l
      ? [
          {
            id: l.inputs.brand.id,
            name: l.inputs.brand.name,
            category: l.inputs.brand.category,
            status: l.brandStatus,
            progress: l.progress,
            done: l.checklist.filter((i) => i.status === "done" || i.status === "not_needed").length,
            total: l.checklist.length,
            workspaceReady: Boolean(l.inputs.profile.workspace_created_at),
          },
        ]
      : [],
  );
}

// ---------------------------------------------------------------------------
// Saving
// ---------------------------------------------------------------------------

async function brandExists(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const { data, error } = await supabase.from("brands").select("id").eq("organization_id", ws.organization.id).eq("id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand");
  if (!data) throw new ServiceError("Brand not found.");
}

/** Inserts or updates the brand's onboarding profile with the given columns. */
async function saveProfileColumns(
  supabase: ServerSupabase,
  ws: Workspace,
  brandId: string,
  values: Omit<TablesUpdate<"client_onboarding_profiles">, "updated_by" | "updated_at">,
) {
  const org = ws.organization.id;
  const { data: existing, error } = await supabase.from("client_onboarding_profiles").select("brand_id").eq("organization_id", org).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the onboarding profile");
  const { error: saveError } = existing
    ? await supabase
        .from("client_onboarding_profiles")
        .update({ ...values, updated_by: ws.user.id, updated_at: new Date().toISOString() })
        .eq("organization_id", org)
        .eq("brand_id", brandId)
    : await supabase.from("client_onboarding_profiles").insert({ ...values, brand_id: brandId, organization_id: org, updated_by: ws.user.id });
  if (saveError) throw toServiceError(saveError, "save the onboarding profile");
}

/** Saves the target marketplaces where the Market Research agent keeps them, so there is one list per brand. */
async function saveTargetMarketplaces(supabase: ServerSupabase, ws: Workspace, brandId: string, targets: OnboardingMarketplace[]) {
  const org = ws.organization.id;
  const target_marketplaces = [...new Set(targets)];
  const { data: existing, error } = await supabase.from("market_research_profiles").select("brand_id").eq("organization_id", org).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the brand's marketplaces");
  const { error: saveError } = existing
    ? await supabase
        .from("market_research_profiles")
        .update({ target_marketplaces, updated_by: ws.user.id, updated_at: new Date().toISOString() })
        .eq("organization_id", org)
        .eq("brand_id", brandId)
    : await supabase.from("market_research_profiles").insert({ brand_id: brandId, organization_id: org, target_marketplaces, updated_by: ws.user.id });
  if (saveError) throw toServiceError(saveError, "save the brand's marketplaces");
}

export async function saveOnboardingProfile(supabase: ServerSupabase, ws: Workspace, input: OnboardingProfileInput) {
  await brandExists(supabase, ws, input.brand_id);
  const { brand_id, target_marketplaces, contacts, ...values } = input;
  await saveProfileColumns(supabase, ws, brand_id, { ...values, contacts: contacts as unknown as Json });
  await saveTargetMarketplaces(supabase, ws, brand_id, target_marketplaces);
}

export async function setItemNotNeeded(supabase: ServerSupabase, ws: Workspace, brandId: string, item: (typeof SKIPPABLE_ITEMS)[number], notNeeded: boolean) {
  await brandExists(supabase, ws, brandId);
  const { data, error } = await supabase.from("client_onboarding_profiles").select("not_needed").eq("organization_id", ws.organization.id).eq("brand_id", brandId).maybeSingle();
  if (error) throw toServiceError(error, "load the onboarding profile");
  const current = new Set(data?.not_needed ?? []);
  if (notNeeded) current.add(item);
  else current.delete(item);
  await saveProfileColumns(supabase, ws, brandId, { not_needed: SKIPPABLE_ITEMS.filter((k) => current.has(k)) });
}

export async function saveMarketplaceAccount(supabase: ServerSupabase, ws: Workspace, input: MarketplaceAccountInput) {
  await brandExists(supabase, ws, input.brand_id);
  const org = ws.organization.id;
  const { brand_id, marketplace, ...values } = input;
  const { data: existing, error } = await supabase
    .from("brand_marketplace_accounts")
    .select("id")
    .eq("organization_id", org)
    .eq("brand_id", brand_id)
    .eq("marketplace", marketplace)
    .maybeSingle();
  if (error) throw toServiceError(error, "load the marketplace account");
  const { error: saveError } = existing
    ? await supabase
        .from("brand_marketplace_accounts")
        .update({ ...values, updated_at: new Date().toISOString() })
        .eq("organization_id", org)
        .eq("id", existing.id)
    : await supabase.from("brand_marketplace_accounts").insert({ ...values, brand_id, marketplace, organization_id: org, created_by: ws.user.id });
  if (saveError) throw toServiceError(saveError, "save the marketplace account");
  return { updated: Boolean(existing) };
}

export async function deleteMarketplaceAccount(supabase: ServerSupabase, ws: Workspace, id: string) {
  const { data, error } = await supabase.from("brand_marketplace_accounts").delete().eq("organization_id", ws.organization.id).eq("id", id).select("brand_id").maybeSingle();
  if (error) throw toServiceError(error, "remove the marketplace account");
  if (!data) throw new ServiceError("Account not found.");
  return data.brand_id;
}

/**
 * Sets up the brand's workspace: one onboarding task per open checklist item
 * (skipping tasks that already exist), the brand's target marketplaces saved
 * for the other agents, and the brand moved to "In progress".
 */
export async function setUpWorkspace(supabase: ServerSupabase, ws: Workspace, brandId: string) {
  const loaded = await loadBrandOnboarding(supabase, ws, brandId);
  if (!loaded) throw new ServiceError("Brand not found.");
  const org = ws.organization.id;

  if (!loaded.savedTargets) {
    await saveTargetMarketplaces(supabase, ws, brandId, defaultMarketplaces(loaded.inputs.brand.category));
  }

  const { data: tasks, error } = await supabase.from("tasks").select("title").eq("organization_id", org).eq("brand_id", brandId).ilike("title", `${TASK_PREFIX}%`).limit(500);
  if (error) throw toServiceError(error, "load the brand's tasks");
  const have = new Set((tasks ?? []).map((t) => t.title.trim().toLowerCase()));
  const fresh = onboardingTaskTitles(loaded.checklist).filter((t) => !have.has(t.toLowerCase()));
  if (fresh.length) {
    const { error: taskError } = await supabase
      .from("tasks")
      .insert(fresh.map((title) => ({ organization_id: org, brand_id: brandId, title, created_by: ws.user.id })));
    if (taskError) throw toServiceError(taskError, "add the onboarding tasks");
  }

  if (loaded.brandStatus === "not_started") {
    const { error: statusError } = await supabase.from("brands").update({ onboarding_status: "in_progress" }).eq("organization_id", org).eq("id", brandId);
    if (statusError) throw toServiceError(statusError, "update the onboarding status");
  }

  await saveProfileColumns(supabase, ws, brandId, { workspace_created_at: loaded.inputs.profile.workspace_created_at ?? new Date().toISOString() });
  return { tasksAdded: fresh.length, brandName: loaded.inputs.brand.name };
}

// ---------------------------------------------------------------------------
// Claude: the request to the client
// ---------------------------------------------------------------------------

/** What Claude sees: the brand, what's in, and what's outstanding. No marketplace IDs or contact details beyond the main contact's name. */
function requestPayload(inputs: OnboardingInputs, checklist: ChecklistItem[]) {
  return {
    brand: { name: inputs.brand.name, category: inputs.brand.category, website: inputs.brand.website_url, main_contact_name: inputs.brand.contact_name },
    target_marketplaces: inputs.targetMarketplaces,
    checklist: checklist.map((i) => ({ item: i.title, status: i.status, have: i.detail })),
    outstanding: outstandingRequests(checklist),
  };
}

export async function generateClientRequest(supabase: ServerSupabase, ws: Workspace, brandId: string): Promise<{ reused: boolean }> {
  const loaded = await loadBrandOnboarding(supabase, ws, brandId);
  if (!loaded) throw new ServiceError("Brand not found.");
  if (loaded.request && !loaded.request.stale) return { reused: true };
  if (!isClaudeConfigured()) throw new ServiceError("AI messages are switched off: ANTHROPIC_API_KEY is not set on the server.");

  let result: Awaited<ReturnType<typeof writeClientRequest>>;
  try {
    result = await withAiUsage({ supabase, ws, brandId: brandId, agent: "client-onboarding" }, () => writeClientRequest(requestPayload(loaded.inputs, loaded.checklist)));
  } catch (err) {
    console.error("[onboarding ai]", err);
    throw new ServiceError(describeClaudeError(err));
  }
  await saveProfileColumns(supabase, ws, brandId, {
    client_request: result.request as unknown as Json,
    request_inputs_hash: loaded.requestHash,
    request_model: result.model,
  });
  return { reused: false };
}
