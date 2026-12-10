import { z } from "zod";
import { websiteUrlSchema } from "./shared";

export const auditRequestSchema = z.object({
  brand_id: z.uuid({ error: "Choose a brand" }),
  website_url: websiteUrlSchema,
});
export type AuditRequest = z.infer<typeof auditRequestSchema>;
