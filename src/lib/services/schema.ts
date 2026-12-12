import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { isSchemaError } from "./errors";

// Cheap probes (no rows returned) for the newest migrations, so the app can
// show "run the database update" instead of crashing when one is missing.
const PROBES = [
  { migration: "20261211000000_brand_health_audit_results.sql", table: "audit_jobs", columns: "audit_type, overall_score, report, model, pages_analyzed" },
  {
    migration: "20261211100000_product_intelligence.sql",
    editorFile: "2026-12-11-product-intelligence-4-steps.sql",
    table: "product_intelligence_runs",
    columns: "id",
  },
  { migration: "20261211200000_listing_content.sql", editorFile: "2026-12-11-listing-content-4-steps.sql", table: "listing_content", columns: "id" },
  // Probes the last table the update creates, so a half-finished update still shows the notice.
  { migration: "20261211300000_pricing_intelligence.sql", editorFile: "2026-12-11-pricing-intelligence-4-steps.sql", table: "pricing_reports", columns: "id" },
  { migration: "20261211400000_inventory.sql", editorFile: "2026-12-11-inventory-4-steps.sql", table: "inventory_reports", columns: "id" },
  { migration: "20261211600000_marketplace_reports.sql", editorFile: "2026-12-11-marketplace-reports-4-steps.sql", table: "marketplace_sales", columns: "id" },
  { migration: "20261211700000_ads_performance.sql", editorFile: "2026-12-11-ads-performance-4-steps.sql", table: "ads_reports", columns: "id" },
  {
    migration: "20261211800000_marketplace_performance.sql",
    editorFile: "2026-12-11-marketplace-performance-4-steps.sql",
    table: "marketplace_performance_reports",
    columns: "id",
  },
  {
    migration: "20261211900000_market_research.sql",
    editorFile: "2026-12-11-market-research-4-steps.sql",
    table: "market_research_reports",
    columns: "id",
  },
  {
    migration: "20261212000000_creative_intelligence.sql",
    editorFile: "2026-12-12-creative-intelligence-4-steps.sql",
    table: "creative_briefs",
    columns: "id",
  },
  {
    migration: "20261212100000_sales_agent.sql",
    editorFile: "2026-12-12-sales-agent-4-steps.sql",
    table: "sales_activities",
    columns: "id",
  },
  {
    migration: "20261212200000_client_onboarding.sql",
    editorFile: "2026-12-12-client-onboarding-4-steps.sql",
    table: "brand_marketplace_accounts",
    columns: "id",
  },
  {
    migration: "20261212300000_client_portal.sql",
    editorFile: "2026-12-12-client-portal-4-steps.sql",
    table: "usage_logs",
    columns: "id",
  },
  {
    migration: "20261212400000_returns_rto.sql",
    editorFile: "2026-12-12-returns-rto-4-steps.sql",
    table: "returns_reports",
    columns: "id",
  },
] as const;

export type MissingMigration = { migration: string; editorFile: string | null };

export type SchemaStatus = { ok: true } | { ok: false; missingMigrations: MissingMigration[] };

export const getSchemaStatus = cache(async (): Promise<SchemaStatus> => {
  const supabase = await createClient();
  const results = await Promise.all(
    // The table names are fixed above; the cast keeps the typed client happy for a dynamic probe.
    PROBES.map((p) => supabase.from(p.table as "audit_jobs").select(p.columns as "id").limit(0)),
  );
  const missingMigrations = PROBES.filter((_, i) => isSchemaError(results[i].error)).map((p) => ({
    migration: p.migration,
    editorFile: "editorFile" in p ? p.editorFile : null,
  }));
  return missingMigrations.length ? { ok: false, missingMigrations } : { ok: true };
});
