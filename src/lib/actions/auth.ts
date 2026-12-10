"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser } from "@/lib/auth/session";
import { credentialsSchema, organizationSchema, safeNextPath } from "@/lib/validation/auth";
import { fieldErrorsOf, type ActionResult } from "@/lib/validation/shared";
import { formToObject } from "./shared";

export async function signIn(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = credentialsSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { ok: false, error: "Email or password is incorrect, or the email is not confirmed yet." };

  revalidatePath("/", "layout");
  redirect(safeNextPath(formData.get("next")));
}

export async function signUp(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const parsed = credentialsSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrorsOf(parsed.error) };

  const h = await headers();
  const origin = h.get("origin") ?? `https://${h.get("host")}`;
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    ...parsed.data,
    options: { emailRedirectTo: `${origin}/auth/confirm?next=/onboarding` },
  });
  if (error) return { ok: false, error: error.message };

  if (data.session) {
    revalidatePath("/", "layout");
    redirect("/onboarding");
  }
  return { ok: true, message: "Check your inbox to confirm your email, then sign in." };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}

export async function createOrganization(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const parsed = organizationSchema.safeParse(formToObject(formData));
  if (!parsed.success) return { ok: false, error: "Check the name.", fieldErrors: fieldErrorsOf(parsed.error) };

  const supabase = await createClient();
  const { data: orgId, error } = await supabase.rpc("create_organization", { org_name: parsed.data.name });
  if (error) {
    console.error("[create_organization]", error.message);
    return { ok: false, error: "Could not create the organization. Please try again." };
  }
  await supabase.from("activity_log").insert({
    organization_id: orgId,
    actor_id: user.id,
    entity_type: "organization",
    entity_id: orgId,
    action: "created",
    summary: `Created organization ${parsed.data.name}`,
  });

  revalidatePath("/", "layout");
  redirect("/dashboard");
}
