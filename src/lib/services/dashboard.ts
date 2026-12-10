import "server-only";
import type { ServerSupabase } from "@/lib/supabase/server";
import type { Workspace } from "@/lib/auth/session";
import { ONBOARDING_STATUSES, PENDING_ONBOARDING } from "@/lib/domain/constants";
import { toServiceError } from "./errors";
import { listRecentActivity } from "./activity";

export type MonthlyCount = { month: string; label: string; brands: number };

/** Last `months` calendar months (oldest first), counting brands created in each. */
export function bucketByMonth(createdAt: string[], months: number, now: Date = new Date()): MonthlyCount[] {
  const buckets: MonthlyCount[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const month = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    buckets.push({ month, label: d.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" }), brands: 0 });
  }
  const index = new Map(buckets.map((b, i) => [b.month, i]));
  for (const iso of createdAt) {
    const i = index.get(iso.slice(0, 7));
    if (i !== undefined) buckets[i].brands += 1;
  }
  return buckets;
}

export async function getDashboardData(supabase: ServerSupabase, ws: Workspace) {
  const org = ws.organization.id;
  const head = { count: "exact" as const, head: true };
  const since = new Date();
  since.setUTCMonth(since.getUTCMonth() - 5, 1);
  since.setUTCHours(0, 0, 0, 0);

  const [brands, onboarded, pending, skus, audits, tasks, statusRows, recentBrands] = await Promise.all([
    supabase.from("brands").select("id", head).eq("organization_id", org),
    supabase.from("brands").select("id", head).eq("organization_id", org).eq("onboarding_status", "completed"),
    supabase.from("brands").select("id", head).eq("organization_id", org).in("onboarding_status", PENDING_ONBOARDING),
    supabase.from("products").select("id", head).eq("organization_id", org),
    supabase.from("audit_jobs").select("id", head).eq("organization_id", org).eq("status", "completed"),
    supabase.from("tasks").select("id", head).eq("organization_id", org).neq("status", "done"),
    supabase.from("brands").select("onboarding_status").eq("organization_id", org),
    supabase.from("brands").select("created_at").eq("organization_id", org).gte("created_at", since.toISOString()),
  ]);

  for (const r of [brands, onboarded, pending, skus, audits, tasks, statusRows, recentBrands]) {
    if (r.error) throw toServiceError(r.error, "load the dashboard");
  }

  const statusCounts = ONBOARDING_STATUSES.map((s) => ({
    status: s.value,
    label: s.label,
    count: (statusRows.data ?? []).filter((b) => b.onboarding_status === s.value).length,
  }));

  return {
    kpis: {
      totalBrands: brands.count ?? 0,
      onboardedBrands: onboarded.count ?? 0,
      pendingOnboarding: pending.count ?? 0,
      totalSkus: skus.count ?? 0,
      completedAudits: audits.count ?? 0,
      pendingTasks: tasks.count ?? 0,
    },
    statusCounts,
    brandsByMonth: bucketByMonth((recentBrands.data ?? []).map((b) => b.created_at), 6),
    activity: await listRecentActivity(supabase, ws, 8),
  };
}
