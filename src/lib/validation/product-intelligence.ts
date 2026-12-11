import { z } from "zod";
import { MAX_INTELLIGENCE_ROWS } from "@/lib/domain/constants";

export const intelligenceUploadSchema = z.object({
  brand_id: z.uuid({ error: "Choose a brand" }),
  file_name: z.string().trim().min(1).max(255),
  headers: z.array(z.string().max(200)).min(1, "The sheet has no header row").max(1000, "The sheet has more than 1,000 columns. Delete the columns you don't need, or save only the product sheet as CSV."),
  // Rows are checked by the rule engine on the server; this only bounds the payload.
  rows: z
    .array(z.record(z.string(), z.unknown()))
    .min(1, "The sheet has no product rows")
    .max(MAX_INTELLIGENCE_ROWS, `The sheet has more than ${MAX_INTELLIGENCE_ROWS} rows. Split it into smaller files.`),
});
export type IntelligenceUpload = z.infer<typeof intelligenceUploadSchema>;
