import { z } from "zod";
import { websiteUrlSchema } from "./shared";
import { WEBSITE_AUDIT_TYPES } from "./audit-report";
import { launchInputsSchema } from "./launch-readiness";

const brandId = z.uuid({ error: "Choose a brand" });

/** Basic and advanced audits read a website; a launch readiness audit reads the checklist instead. */
export const auditRequestSchema = z.preprocess(
  (v) => (v && typeof v === "object" && !("audit_type" in v && (v as { audit_type?: unknown }).audit_type) ? { ...v, audit_type: "basic" } : v),
  z.discriminatedUnion("audit_type", [
    z.object({ brand_id: brandId, audit_type: z.enum(WEBSITE_AUDIT_TYPES), website_url: websiteUrlSchema }),
    z.object({ brand_id: brandId, audit_type: z.literal("launch"), launch: launchInputsSchema }),
  ]),
);
export type AuditRequest = z.infer<typeof auditRequestSchema>;

/** Builds the request object from the audit form. Defaults to a basic audit. */
export function auditRequestFromForm(formData: FormData) {
  const get = (k: string) => {
    const v = formData.get(k);
    return typeof v === "string" ? v : undefined;
  };
  const auditType = get("audit_type") || "basic";
  if (auditType !== "launch") return { brand_id: get("brand_id"), audit_type: auditType, website_url: get("website_url") };
  return {
    brand_id: get("brand_id"),
    audit_type: "launch",
    launch: {
      gst: get("gst"),
      trademark: get("trademark"),
      licences: get("licences"),
      barcodes: get("barcodes"),
      photos: get("photos"),
      packaging: get("packaging"),
      fulfilment: get("fulfilment"),
      target_marketplaces: formData.getAll("target_marketplaces").filter((v): v is string => typeof v === "string"),
      notes: get("notes"),
    },
  };
}

/** Field errors keyed by the innermost field name, so nested checklist answers map to their form fields. */
export function auditFieldErrors(error: z.ZodError) {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = [...issue.path].reverse().find((p) => typeof p === "string") ?? "form";
    (out[key as string] ??= []).push(issue.message);
  }
  return out;
}
