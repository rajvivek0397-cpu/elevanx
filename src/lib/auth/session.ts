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

/** For pages: signed in and in an organization, or redirect. Client users go to their portal. */
export async function requireWorkspace(): Promise<Workspace> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const ws = await getWorkspace();
  if (!ws) {
    if ((await getClientBrands()).length) redirect("/portal");
    redirect("/onboarding");
  }
  return ws;
}

export type ClientBrand = {
  id: string;
  name: string;
  category: string;
  websiteUrl: string | null;
  onboardingStatus: string;
  agencyName: string;
  role: "client_admin" | "client_viewer";
};

export type ClientContext = { user: CurrentUser; brand: ClientBrand; brands: ClientBrand[]; canAct: boolean };

/**
 * The brands the signed-in user can see as a client. First turns any
 * invites for their confirmed email into memberships, so a newly invited
 * client lands in the portal on their first sign-in.
 * Empty when the tables aren't there yet (database update not run).
 */
export const getClientBrands = cache(async (): Promise<ClientBrand[]> => {
  const user = await getCurrentUser();
  if (!user) return [];
  const supabase = await createClient();
  const accepted = await supabase.rpc("accept_brand_invites");
  if (accepted.error) {
    console.error("[accept_brand_invites]", accepted.error.message);
    return [];
  }
  const { data, error } = await supabase.rpc("client_brands");
  if (error) {
    console.error("[client_brands]", error.message);
    return [];
  }
  return (data ?? []).map((b) => ({
    id: b.id,
    name: b.name,
    category: b.category,
    websiteUrl: b.website_url,
    onboardingStatus: b.onboarding_status,
    agencyName: b.agency_name,
    role: b.role,
  }));
});

/** For portal pages: a client user of this brand, or redirect. */
export async function requireClientBrand(brandId: string): Promise<ClientContext> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const brands = await getClientBrands();
  const brand = brands.find((b) => b.id === brandId);
  if (!brand) redirect("/portal");
  return { user, brand, brands, canAct: brand.role === "client_admin" };
}
