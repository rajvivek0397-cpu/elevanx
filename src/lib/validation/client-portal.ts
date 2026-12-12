import { z } from "zod";
import { APPROVAL_KINDS, FILE_CATEGORIES, REQUEST_CATEGORIES, SERVICES } from "@/lib/domain/client-portal";
import { emptyToUndefined, uuidSchema } from "./shared";

const values = <T extends readonly { value: string }[]>(list: T) => list.map((x) => x.value) as [T[number]["value"], ...T[number]["value"][]];
const optionalText = (max: number) => z.preprocess(emptyToUndefined, z.string().trim().max(max, `Keep it under ${max} characters`).optional());

export const inviteSchema = z.object({
  brand_id: uuidSchema,
  email: z.string().trim().toLowerCase().pipe(z.email({ error: "Enter a valid email address" }).max(254)),
  role: z.enum(["client_admin", "client_viewer"]).default("client_admin"),
});

export const requestSchema = z.object({
  brand_id: uuidSchema,
  title: z.string().trim().min(3, "Say in a few words what you need").max(200),
  details: optionalText(4000),
  category: z.enum(values(REQUEST_CATEGORIES)).default("other"),
});

export const requestUpdateSchema = z.object({
  id: uuidSchema,
  status: z.enum(["open", "in_progress", "done", "declined"]),
  response: optionalText(2000),
});

export const fileMetaSchema = z.object({
  brand_id: uuidSchema,
  category: z.enum(values(FILE_CATEGORIES)).default("other"),
  note: optionalText(500),
});

export const approvalSchema = z.object({
  brand_id: uuidSchema,
  title: z.string().trim().min(3, "Give it a short title").max(200),
  kind: z.enum(values(APPROVAL_KINDS)).default("other"),
  content: optionalText(20000),
  file_id: z.preprocess(emptyToUndefined, uuidSchema.optional()),
});

export const answerSchema = z.object({
  id: uuidSchema,
  brand_id: uuidSchema,
  answer: z.string().trim().min(2, "Write your answer").max(4000),
});

export const decisionSchema = z
  .object({
    id: uuidSchema,
    brand_id: uuidSchema,
    decision: z.enum(["approved", "changes_requested"]),
    comment: optionalText(2000),
  })
  .refine((v) => v.decision === "approved" || (v.comment?.length ?? 0) >= 3, { path: ["comment"], error: "Say what should change" });

const money = z.coerce.number({ error: "Enter a number" }).min(0, "Can't be negative").max(99_999_999);

export const subscriptionSchema = z.object({
  brand_id: uuidSchema,
  plan_name: z.string().trim().min(2, "Name the plan").max(80),
  services: z.array(z.enum(values(SERVICES))).default([]),
  monthly_fee: money,
  billing_cycle: z.enum(["monthly", "quarterly", "yearly"]).default("monthly"),
  status: z.enum(["trial", "active", "paused", "cancelled"]).default("active"),
  started_on: z.iso.date({ error: "Pick a start date" }),
  renews_on: z.preprocess(emptyToUndefined, z.iso.date().optional()),
  ai_budget_usd: z.preprocess(emptyToUndefined, z.coerce.number().min(0).max(1_000_000).optional()),
  notes: optionalText(1000),
});
