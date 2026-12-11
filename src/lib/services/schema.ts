import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isSchemaError } from "./errors";

// Cheap probes (no rows returned) for the newest migrations, so the app can
// show "run the database update" instead of crashing when one is missing.
const PROBES = [
  { migration: "20261211000000_brand_health_audit_results.sql", table: "audit_jobs", columns: "audit_type, overall_score, report, model, pages_analyzed" },
  { migration: "20261211100000_product_intelligence.sql", table: "product_intelligence_runs", columns: "id" },
] as const;

export type SchemaStatus = { ok: true } | { ok: false; missingMigrations: string[] };

export const getSchemaStatus = cache(async (): Promise<SchemaStatus> => {
  const supabase = await createClient();
  const results = await Promise.all(
    // The table names are fixed above; the cast keeps the typed client happy for a dynamic probe.
    PROBES.map((p) => supabase.from(p.table as "audit_jobs").select(p.columns as "id").limit(0)),
  );
  const missingMigrations = PROBES.filter((_, i) => isSchemaError(results[i].error)).map((p) => p.migration);
  return missingMigrations.length ? { ok: false, missingMigrations } : { ok: true };
});
