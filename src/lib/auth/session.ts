import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import type { Enums } from "@/types/database";

export type CurrentUser = { id: string; email: string | null };

export type Workspace = {
  user: CurrentUser;
  organization: { id: string; name: string };
  role: Enums<"org_role">;
  canWrite: boolean;
};

const WRITE_ROLES: Enums<"org_role">[] = ["owner", "admin", "member"];

/** The verified signed-in user, or null. Deduplicated per request. */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims?.sub) return null;
  const email = typeof data.claims.email === "string" ? data.claims.email : null;
  return { id: data.claims.sub, email };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/**
 * The signed-in user's active organization (tenant). For now the earliest
 * membership is active; an organization switcher can set this later.
 */
export const getWorkspace = cache(async (): Promise<Workspace | null> => {
  const user = await getCurrentUser();
  if (!user) return null;

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("organization_members")
    .select("role, created_at, organizations ( id, name )")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) throw new Error(`Could not load your organization: ${error.message}`);
  if (!data?.organizations) return null;

  return {
    user,
    organization: { id: data.organizations.id, name: data.organizations.name },
    role: data.role,
    canWrite: WRITE_ROLES.includes(data.role),
  };
});

/** For pages: signed in and in an organization, or redirect. */
export async function requireWorkspace(): Promise<Workspace> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const ws = await getWorkspace();
  if (!ws) redirect("/onboarding");
  return ws;
}
