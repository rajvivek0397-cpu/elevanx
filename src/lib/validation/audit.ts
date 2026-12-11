import { z } from "zod";
import { websiteUrlSchema } from "./shared";
import { AUDIT_TYPES } from "./audit-report";

export const auditRequestSchema = z.object({
  brand_id: z.uuid({ error: "Choose a brand" }),
  website_url: websiteUrlSchema,
  audit_type: z.enum(AUDIT_TYPES, { error: "Choose basic or advanced" }).default("basic"),
});
export type AuditRequest = z.infer<typeof auditRequestSchema>;
