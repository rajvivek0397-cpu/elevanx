# ElevanX – Database Schema

> Reference document 4 of 5 for **ElevanX – AI E-commerce Accelerator | Master Development**.
> Status as of 12 December 2026. Database: **Supabase Postgres** with **Row Level Security on every table**.
> Source of truth: `supabase/migrations/` in `rajvivek0397-cpu/elevanx`. If this document and a migration disagree, the migration wins.

---

## 1. Tenancy and security model

- **Tenant = organization.** The ElevanX team is an `agency` organization; `client` organizations are supported by the type for the future Client Portal.
- Every business table carries **`organization_id`**; brand-level tables also carry **`brand_id`** and reference the brand with a **composite foreign key `(organization_id, brand_id) → brands(organization_id, id)`**, so a row can never point at another tenant's brand.
- Access comes from `organization_members (organization_id, user_id, role)`.
- Helper functions used in policies: `is_org_member(org)`, `has_org_role(org, roles[])`, `can_write_org(org)` (owner/admin/member).
- **Policies:** members read; owner/admin/member write; `viewer` read-only; destructive actions (e.g. delete brand) owner/admin only; history/log tables append-only. No grants to `anon`; no public policies. The service-role key is never used by the app.
- `created_by` / `updated_by` / `requested_by` record `auth.uid()`, enforced by RLS.
- `set_updated_at()` trigger maintains `updated_at`.
- **Each module has an RLS test** in `supabase/tests/` (cross-tenant denied, viewer read-only, anon denied), run by `npm run test:db`.

> **Difference from the original plan:** the plan proposed isolating by `brand_id` alone with roles `owner/admin/operator/client_viewer`. The build isolates by **organization** (with brand pinned through the composite key) and uses roles `owner/admin/member/viewer`. Per-brand client access will be added with the Client Portal (see §6).

## 2. Enums

| Type | Values |
| --- | --- |
| `org_role` | owner, admin, member, viewer |
| `org_kind` | agency, client |
| `onboarding_status` | not_started, in_progress, completed, on_hold |
| `audit_job_status` | queued, running, completed, failed, cancelled |
| `task_status` | open, in_progress, done |
| `pi_run_status` | Product Intelligence run status |

## 3. Tables built (on `main`)

### 3.1 Foundation — `20261210000000_elevanx_foundation.sql`

| Table | Purpose | Key columns |
| --- | --- | --- |
| `organizations` | Workspaces (ElevanX and future client orgs) | id, name, kind (`org_kind`), created_by |
| `organization_members` | User ↔ organization with role | organization_id, user_id, role (`org_role`) |
| `brands` | Client brand master | id, organization_id, name, website_url, category, country (ISO-2), contact_name/email/phone, onboarding_status, notes |
| `products` | Master SKU catalogue | id, organization_id, brand_id, sku (unique per brand, case/space-insensitive), name, category, mrp, selling_price (≤ MRP), currency |
| `product_imports` | CSV import history | brand_id, file_name, total/imported/duplicate/invalid rows |
| `audit_jobs` | Brand Health Audit runs and results | brand_id, website_url, status, requested_by, error_message, started/completed_at |
| `tasks` | Pending work and deliverables per brand | brand_id, title, status, due_date, completed_at |
| `activity_log` | Append-only audit trail | actor_id, entity_type, entity_id, action, summary |

Functions: `create_organization()` (creates org + owner membership), `list_product_categories()`.

### 3.2 Brand Health Audit — `20261211000000_brand_health_audit_results.sql`, `20261211400000_launch_readiness_audit.sql`

Adds to `audit_jobs`: `audit_type` (`basic` | `advanced` | `launch`), `overall_score` (0–100), `report` (JSON), `model`, `pages_analyzed`, and `launch_inputs` (launch checklist). A website is required unless the type is `launch`.

### 3.3 Product Intelligence — `20261211100000_product_intelligence.sql`

| Table | Purpose | Key columns |
| --- | --- | --- |
| `product_intelligence_runs` | One uploaded SKU sheet analysis | brand_id, file_name, sku_count, status, summary, insights (AI), ai_model, ai_error |
| `product_intelligence_items` | One row per SKU in the sheet | run_id, brand_id, line, sku, name, attributes, completeness, readiness, missing[], issues, content_hash, ai, ai_model |

Function `pi_item_matches_run()` keeps items on the same brand/org as their run.

### 3.4 Listing & Content — `20261211200000_listing_content.sql`

| Table | Key columns |
| --- | --- |
| `listing_content` | brand_id, run_id, item_id, sku, name, status, content (edited), ai_content (original), facts_hash, ai_model, reused, edited, approved_by, approved_at |

### 3.5 Pricing & Market Intelligence — `20261211300000_pricing_intelligence.sql`

| Table | Key columns |
| --- | --- |
| `pricing_settings` | organization_id (one per org), settings (fee tables, target margins) |
| `pricing_costs` | brand_id, sku, unit_cost, packaging_cost, other_cost |
| `competitor_prices` | brand_id, sku, marketplace, competitor, product, price, url, observed_on, source |
| `pricing_reports` | brand_id, run_id, report, inputs_hash, ai_model |

### 3.6 Inventory & Warehouse — `20261211400000_inventory.sql` (renamed to `20261211500000_inventory.sql` in open PR #15)

| Table | Key columns |
| --- | --- |
| `inventory_settings` | brand_id, settings (lead time, MOQ, cover targets) |
| `inventory_uploads` | brand_id, kind, source, file_name, row/sku counts, as_of, period_start/end |
| `inventory_stock` | upload_id, source, location, sku, available, inbound, reserved, unsellable, age buckets (0–90, 91–180, 181–365, 365+), received_on, book_qty, counted_qty, unit_cost, lead_time_days, moq |
| `inventory_sales` | upload_id, sku, channel, sold_on, units |
| `inventory_reports` | brand_id, report, inputs_hash, ai_model |

### 3.7 Marketplace reports — `20261211600000_marketplace_reports.sql`

| Table | Key columns |
| --- | --- |
| `marketplace_report_uploads` | brand_id, marketplace, kind, file_name, row/sku counts, period_start/end, daily_rows (added later) |
| `marketplace_listings` | upload_id, marketplace, sku, listing_id, title, price, mrp, quantity, status, status_detail |
| `marketplace_sales` | upload_id, marketplace, sku, listing_id, title, units, revenue, sessions, page_views, buy_box_pct |

### 3.8 Ads & Performance — `20261211700000_ads_performance.sql`

| Table | Key columns |
| --- | --- |
| `ads_settings` | brand_id, settings (target ACoS etc.) |
| `ads_uploads` | brand_id, marketplace, report_type, file_name, row_count, period, spend, sales |
| `ads_lines` | upload_id, marketplace, report_type, campaign, ad_group, sku, product_name, search_term, targeting, match_type, impressions, clicks, spend, orders, sales |
| `ads_reports` | brand_id, report, inputs_hash, ai_model |

### 3.9 Marketplace Performance — `20261211800000_marketplace_performance.sql`

| Table | Key columns |
| --- | --- |
| `marketplace_sales_daily` | upload_id, marketplace, sku, day, units, revenue, cancelled_units, returned_units |
| `marketplace_health_checks` | brand_id, marketplace, checked_on, seller_rating, product_rating, ratings_count, order_defect_pct, cancellation_pct, late_dispatch_pct, account_health_score, note |
| `marketplace_performance_reports` | brand_id, report, inputs_hash, ai_model |

### 3.10 Market Research — `20261211900000_market_research.sql`

| Table | Key columns |
| --- | --- |
| `market_research_profiles` | brand_id (one per brand), focus, target_marketplaces[], price_min/max, known_competitors, notes, web_research |
| `market_research_uploads` | brand_id, kind, marketplace, file_name, row_count |
| `market_competitor_listings` | upload_id, marketplace, competitor, title, product_id, price, mrp, rating, reviews, sales_rank, monthly_units, monthly_revenue, url |
| `market_keywords` | upload_id, marketplace, keyword, search_volume, search_rank, impressions, clicks, purchases, competing_products |
| `market_research_reports` | brand_id, report, sources, web_research, inputs_hash, ai_model |

### 3.11 Creative Intelligence — `20261212000000_creative_intelligence.sql`

| Table | Key columns |
| --- | --- |
| `creative_images` | brand_id, sku, position, file_name, source, source_url, format, width, height, file_bytes, sha256, thumbnail, review_copy, measured, shot_type, shot_type_by, vision, vision_model, vision_error |
| `creative_briefs` | brand_id, sku, brief, inputs_hash, ai_model |

### 3.12 Sales agent — `20261212100000_sales_agent.sql`

| Table | Key columns |
| --- | --- |
| `sales_prospects` | company_name, website_url, category, city, contact_*, source, source_note, source_urls, stage (new → … → won/lost), next_follow_up_on, last_contacted_on, presence, audit_status, audit, audit_score, audit_model, audit_error, brand_id (when won) |
| `sales_emails` | prospect_id, step, subject, body, status, wait_days, due_on, sent_on, ai_model |
| `sales_activities` | prospect_id, kind, summary (append-only) |

## 4. Tables in open pull requests

### Client Onboarding — PR #28, `20261212200000_client_onboarding.sql`

| Table | Key columns |
| --- | --- |
| `client_onboarding_profiles` | brand_id (one per brand), legal_name, business_type, gstin (validated), registered_address, trademark_status/number, brand_story, target_customer, usp, fulfilment, warehouse_city, contacts, not_needed[], client_request, request_inputs_hash, request_model, workspace_created_at |
| `brand_marketplace_accounts` | brand_id, marketplace, status, seller_id, store_name, contact_*, team_access, notes (passwords/OTPs refused by check constraints) |

### Migration fixes

- PR #14: makes the launch readiness migration safe to re-run.
- PR #15: renames the inventory migration to `20261211500000_inventory.sql` so its order is defined.

## 5. Entity relationships (built)

```
organizations 1─* organization_members *─1 auth.users
organizations 1─* brands
brands 1─* products, product_imports, audit_jobs, tasks
brands 1─* product_intelligence_runs 1─* product_intelligence_items
product_intelligence_items 1─0..1 listing_content
brands 1─* pricing_costs, competitor_prices, pricing_reports(─ run)
organizations 1─1 pricing_settings
brands 1─1 inventory_settings; brands 1─* inventory_uploads 1─* inventory_stock, inventory_sales
brands 1─* marketplace_report_uploads 1─* marketplace_listings, marketplace_sales, marketplace_sales_daily
brands 1─* marketplace_health_checks, marketplace_performance_reports
brands 1─1 ads_settings; brands 1─* ads_uploads 1─* ads_lines; brands 1─* ads_reports
brands 1─1 market_research_profiles; brands 1─* market_research_uploads 1─* market_competitor_listings, market_keywords
brands 1─* creative_images, creative_briefs (per sku)
organizations 1─* activity_log
organizations 1─* sales_prospects 1─* sales_emails, sales_activities; sales_prospects *─0..1 brands
(PR) brands 1─1 client_onboarding_profiles; brands 1─* brand_marketplace_accounts
```

## 6. Planned tables (from the business plan, not built)

| Planned table | What it stores | Current stand-in |
| --- | --- | --- |
| `profiles` | User display data | `auth.users` only |
| `brand_channels` | Marketplaces a brand sells on | `market_research_profiles.target_marketplaces`; PR #28 `brand_marketplace_accounts` |
| `categories`, `product_attributes` | Category tree, structured attributes | `products.category`; `product_intelligence_items.attributes` (JSON) |
| `listings` | Live marketplace listings | `marketplace_listings` (from uploaded reports) |
| `price_history` | Price changes over time | `competitor_prices.observed_on` |
| `inventory_snapshots` | Stock by SKU, location, channel | `inventory_stock` per upload |
| `sales_daily` | Daily sales | `marketplace_sales_daily` |
| `returns` | Returns and RTO with reasons | `marketplace_sales_daily.returned_units` / `cancelled_units` |
| `ad_performance` | Advertising performance | `ads_lines` |
| `uploaded_files` | Original files in Storage | Per-module upload tables (originals not stored) |
| `audit_reports`, `audit_findings` | Audit report and individual findings | `audit_jobs` report JSON |
| `agent_runs`, `agent_outputs` | Generic run log with model, tokens, cost | Per-module `*_reports` / runs with `ai_model`, `inputs_hash`; **no token logging yet** |
| `approvals` | Client approval history | `listing_content.approved_by/at` (team approval only) |
| `integrations` | Connected marketplace accounts/API tokens | none |
| `subscriptions` | Client plans and service packages | none |
| `usage_logs` | API usage and cost per client | none |

## 7. Applying changes

1. **CLI:** `npx supabase link --project-ref <ref>` then `npx supabase db push`.
2. **SQL Editor:** paste each migration oldest first. If the editor says *Only singular query allowed* or rejects `DO` blocks, use the matching file in `supabase/sql-editor/` (one-statement, step-by-step or 4-step versions; every line short; safe to run twice).
3. The app probes the newest table of each module (`src/lib/services/schema.ts`) and shows a "run the database update" notice if it's missing.
4. Every new table needs: `organization_id`, composite brand FK where relevant, RLS enabled with member/writer/viewer policies, no `anon` grant, an RLS test, a probe, and types in `src/types/database.ts`.
