-- ElevanX: Marketplace Performance database update in 4 small steps
--
-- For SQL tools that run one command at a time and reject CREATE POLICY
-- (errors like "Expected: an object type after CREATE").
-- It applies supabase/migrations/20261211800000_marketplace_performance.sql,
-- unchanged, through a temporary helper that step 4 deletes.
-- Needs the Marketplace reports update first
-- (2026-12-11-marketplace-reports-4-steps.sql).
--
-- For each step, in order: copy only the lines between START and END,
-- paste them into an empty query box, press Run, wait for Success.
-- Step 3 is long: copy all of it, down to the line that ends in ");".
-- No line in this file is longer than 100 characters, so nothing gets cut
-- off when it is copied.
-- Every step is safe to run again: if you're not sure a step worked, just
-- run it once more.

-- ===================== STEP 1 of 4 START (Make a private, temporary helper area (nobody but you can use it)) =====================
create schema if not exists elevanx_setup;
-- ===================== STEP 1 of 4 END =====================

-- ===================== STEP 2 of 4 START (Add a small helper that runs the update) =====================
create or replace function elevanx_setup.run(q text) returns void language plpgsql as $$ begin execute q; end $$;
-- ===================== STEP 2 of 4 END =====================

-- ===================== STEP 3 of 4 START (Run the whole Marketplace Performance update in one go) =====================
select elevanx_setup.run($elevanx$
-- Marketplace Performance agent
-- Tracks how each brand sells on Amazon and Flipkart over time, from the
-- same seller reports uploaded under Brand audits -> Marketplace reports.
--
-- marketplace_report_uploads.daily_rows: how many day-by-day lines a sales
--   report added to marketplace_sales_daily (0 for reports without order
--   dates, such as the Amazon Business Report). Sales reports are now kept
--   as history: a new one only replaces older ones of the same marketplace
--   whose dates overlap and that are the same sort of file (with or without
--   order dates), so a business report and an orders report for the same
--   month are both kept.
-- marketplace_sales_daily: units, sales, cancelled and returned units per SKU
--   per day, from order-level sales files (Amazon orders report, Flipkart
--   orders or sales report). Deleted with its upload.
-- marketplace_health_checks: account health and ratings typed in from Seller
--   Central / Flipkart Seller Hub (seller rating, product rating, ratings
--   count, order defect rate, cancellation rate, late dispatch rate, Amazon
--   account health rating), one row per marketplace per check.
-- marketplace_performance_reports: Claude's performance report for a brand.
--   All the maths is plain code; Claude only interprets it.
--
-- Safe to run more than once: tables, columns and indexes use IF NOT EXISTS
-- and every policy is dropped before it is created again. No triggers, DO
-- blocks or new types, so it also runs through the 4-step file in
-- supabase/sql-editor/. Needs 20261211600000_marketplace_reports.sql first.
-- Same tenant model as the other tables: organization_id on every row, RLS,
-- and composite foreign keys so a row can't point at another tenant's data.

alter table public.marketplace_report_uploads
  add column if not exists daily_rows integer not null default 0
    check (daily_rows >= 0);

create index if not exists marketplace_report_uploads_period_idx
  on public.marketplace_report_uploads (brand_id, marketplace, kind, period_end desc);

create table if not exists public.marketplace_sales_daily (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  marketplace text not null check (marketplace in ('amazon', 'flipkart')),
  sku text not null
    check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  day date not null,
  -- Units sold and not cancelled or returned, and their sales in rupees.
  units integer not null default 0 check (units between 0 and 10000000),
  revenue numeric(14, 2) check (revenue is null or revenue >= 0),
  cancelled_units integer not null default 0
    check (cancelled_units between 0 and 10000000),
  returned_units integer not null default 0
    check (returned_units between 0 and 10000000),
  created_at timestamptz not null default now(),
  foreign key (upload_id, organization_id)
    references public.marketplace_report_uploads (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists marketplace_sales_daily_brand_idx
  on public.marketplace_sales_daily (brand_id, marketplace, day);

create index if not exists marketplace_sales_daily_upload_idx
  on public.marketplace_sales_daily (upload_id);

create table if not exists public.marketplace_health_checks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  marketplace text not null check (marketplace in ('amazon', 'flipkart')),
  checked_on date not null,
  -- Seller (store) rating and average product rating, out of 5.
  seller_rating numeric(3, 2)
    check (seller_rating is null or seller_rating between 0 and 5),
  product_rating numeric(3, 2)
    check (product_rating is null or product_rating between 0 and 5),
  ratings_count integer
    check (ratings_count is null or ratings_count between 0 and 100000000),
  -- Percentages as shown in Seller Central / Seller Hub.
  order_defect_pct numeric(5, 2)
    check (order_defect_pct is null or order_defect_pct between 0 and 100),
  cancellation_pct numeric(5, 2)
    check (cancellation_pct is null or cancellation_pct between 0 and 100),
  late_dispatch_pct numeric(5, 2)
    check (late_dispatch_pct is null or late_dispatch_pct between 0 and 100),
  -- Amazon Account Health Rating, 0 to 1000.
  account_health_score integer
    check (account_health_score is null or account_health_score between 0 and 1000),
  note text check (note is null or char_length(note) <= 300),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists marketplace_health_checks_brand_idx
  on public.marketplace_health_checks (brand_id, marketplace, checked_on desc);

create table if not exists public.marketplace_performance_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null unique,
  report jsonb not null check (jsonb_typeof(report) = 'object'),
  -- Hash of the numbers Claude saw, so the page can tell when they changed.
  inputs_hash text not null check (char_length(inputs_hash) = 64),
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.marketplace_sales_daily enable row level security;

alter table public.marketplace_health_checks enable row level security;

alter table public.marketplace_performance_reports enable row level security;

drop policy if exists "members read marketplace daily sales"
  on public.marketplace_sales_daily;

create policy "members read marketplace daily sales"
  on public.marketplace_sales_daily
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "staff insert marketplace daily sales"
  on public.marketplace_sales_daily;

create policy "staff insert marketplace daily sales"
  on public.marketplace_sales_daily
  for insert to authenticated with check (public.can_write_org(organization_id));

drop policy if exists "staff delete marketplace daily sales"
  on public.marketplace_sales_daily;

create policy "staff delete marketplace daily sales"
  on public.marketplace_sales_daily
  for delete to authenticated using (public.can_write_org(organization_id));

drop policy if exists "members read marketplace health checks"
  on public.marketplace_health_checks;

create policy "members read marketplace health checks"
  on public.marketplace_health_checks
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "staff insert marketplace health checks"
  on public.marketplace_health_checks;

create policy "staff insert marketplace health checks"
  on public.marketplace_health_checks
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));

drop policy if exists "staff delete marketplace health checks"
  on public.marketplace_health_checks;

create policy "staff delete marketplace health checks"
  on public.marketplace_health_checks
  for delete to authenticated using (public.can_write_org(organization_id));

drop policy if exists "members read marketplace performance reports"
  on public.marketplace_performance_reports;

create policy "members read marketplace performance reports"
  on public.marketplace_performance_reports
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "staff insert marketplace performance reports"
  on public.marketplace_performance_reports;

create policy "staff insert marketplace performance reports"
  on public.marketplace_performance_reports
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));

drop policy if exists "staff update marketplace performance reports"
  on public.marketplace_performance_reports;

create policy "staff update marketplace performance reports"
  on public.marketplace_performance_reports
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete marketplace performance reports"
  on public.marketplace_performance_reports;

create policy "staff delete marketplace performance reports"
  on public.marketplace_performance_reports
  for delete to authenticated using (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants: daily lines and health checks are added and deleted, never edited.
-- The identity columns of a report never change.
-- ---------------------------------------------------------------------------
revoke all on public.marketplace_sales_daily from anon, authenticated;

revoke all on public.marketplace_health_checks from anon, authenticated;

revoke all on public.marketplace_performance_reports from anon, authenticated;

grant select, insert, delete on public.marketplace_sales_daily to authenticated;

grant select, insert, delete on public.marketplace_health_checks to authenticated;

grant select, insert, delete on public.marketplace_performance_reports to authenticated;

grant update (report, inputs_hash, ai_model, created_by, updated_at)
  on public.marketplace_performance_reports to authenticated;
$elevanx$);
-- ===================== STEP 3 of 4 END =====================

-- ===================== STEP 4 of 4 START (Remove the temporary helper again) =====================
drop schema if exists elevanx_setup cascade;
-- ===================== STEP 4 of 4 END =====================
