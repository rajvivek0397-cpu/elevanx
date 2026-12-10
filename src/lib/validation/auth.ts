import { z } from "zod";

export const credentialsSchema = z.object({
  email: z.email({ error: "Enter a valid email" }).max(254),
  password: z.string().min(8, "Password must be at least 8 characters").max(72),
});

export const organizationSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(120),
});

/** Only allow redirects to same-site paths after login. */
export function safeNextPath(next: unknown) {
  if (typeof next !== "string") return "/dashboard";
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/dashboard";
  return next;
}
