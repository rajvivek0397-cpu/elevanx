-- ElevanX: Ads & Performance database update in 4 small steps
--
-- For SQL tools that run one command at a time and reject CREATE POLICY
-- (errors like "Expected: an object type after CREATE").
-- It applies supabase/migrations/20261211700000_ads_performance.sql,
-- unchanged, through a temporary helper that step 4 deletes.
-- Needs the earlier updates first (it only uses the brands table).
--
-- For each step, in order: copy only the lines between START and END,
-- paste them into an empty query box, press Run, wait for Success.
-- Step 3 is long: copy all of it, down to the line that ends in ");".
-- Every step is safe to run again: if you're not sure a step worked, just
-- run it once more.

-- ===================== STEP 1 of 4 START (Make a private, temporary helper area (nobody but you can use it)) =====================
create schema if not exists elevanx_setup;
-- ===================== STEP 1 of 4 END =====================

-- ===================== STEP 2 of 4 START (Add a small helper that runs the update) =====================
create or replace function elevanx_setup.run(q text) returns void language plpgsql as $$ begin execute q; end $$;
-- ===================== STEP 2 of 4 END =====================

-- ===================== STEP 3 of 4 START (Run the whole Ads & Performance update in one go) =====================
select elevanx_setup.run($elevanx$
-- Ads & Performance agent
-- ads_settings: one row per brand with the ad rules (target ACoS, when a search
--   term counts as wasted, when it is worth scaling). Without a row the app
--   uses its built-in defaults.
-- ads_uploads: one row per uploaded report: Amazon or Flipkart, and campaign,
--   advertised product, search term or total sales (for TACoS). Nothing comes
--   from a live marketplace API. A new report of the same marketplace and
--   type replaces the older one (the app deletes the old upload).
-- ads_lines: the lines of a report (one per campaign, SKU or search term),
--   added up over the report's dates.
-- ads_reports: Claude's ads recommendations for a brand. All the maths is
--   plain code; Claude only interprets it.
--
-- Safe to run more than once: tables and indexes use IF NOT EXISTS and every
-- policy is dropped before it is created again. No triggers, DO blocks or new
-- types, so it also runs through the helper in supabase/sql-editor/.
-- Same tenant model as the other tables: organization_id on every row, RLS,
-- and composite foreign keys so a row can't point at another tenant's data.
-- SKUs are stored trimmed and upper-cased (normalizeSku in the app).

create table if not exists public.ads_settings (
  brand_id uuid primary key,
  organization_id uuid not null,
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create table if not exists public.ads_uploads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  marketplace text not null check (marketplace in ('amazon', 'flipkart')),
  report_type text not null check (report_type in ('campaign', 'product', 'search_term', 'total_sales')),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 200),
  row_count integer not null check (row_count >= 0),
  -- First and last day in the file, when it has dates.
  period_start date,
  period_end date,
  spend numeric(14, 2) not null default 0 check (spend >= 0),
  sales numeric(14, 2) not null default 0 check (sales >= 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint ads_uploads_id_org_key unique (id, organization_id),
  constraint ads_uploads_period check (period_start is null or period_end is null or period_start <= period_end),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists ads_uploads_brand_idx on public.ads_uploads (brand_id, marketplace, report_type, created_at desc);

create table if not exists public.ads_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  marketplace text not null check (marketplace in ('amazon', 'flipkart')),
  report_type text not null check (report_type in ('campaign', 'product', 'search_term', 'total_sales')),
  campaign text check (campaign is null or char_length(campaign) <= 300),
  ad_group text check (ad_group is null or char_length(ad_group) <= 300),
  sku text check (sku is null or (char_length(sku) between 1 and 64 and sku = upper(btrim(sku)))),
  product_name text check (product_name is null or char_length(product_name) <= 300),
  search_term text check (search_term is null or char_length(search_term) <= 300),
  targeting text check (targeting is null or char_length(targeting) <= 300),
  match_type text check (match_type is null or char_length(match_type) <= 40),
  impressions bigint not null default 0 check (impressions >= 0),
  clicks integer not null default 0 check (clicks >= 0),
  spend numeric(14, 2) not null default 0 check (spend >= 0),
  orders integer not null default 0 check (orders >= 0),
  sales numeric(14, 2) not null default 0 check (sales >= 0),
  created_at timestamptz not null default now(),
  foreign key (upload_id, organization_id)
    references public.ads_uploads (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists ads_lines_brand_idx on public.ads_lines (brand_id, marketplace, report_type);

create index if not exists ads_lines_upload_idx on public.ads_lines (upload_id);

create table if not exists public.ads_reports (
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
alter table public.ads_settings enable row level security;

alter table public.ads_uploads enable row level security;

alter table public.ads_lines enable row level security;

alter table public.ads_reports enable row level security;

drop policy if exists "members read ads settings" on public.ads_settings;

create policy "members read ads settings" on public.ads_settings
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "staff insert ads settings" on public.ads_settings;

create policy "staff insert ads settings" on public.ads_settings
  for insert to authenticated with check (public.can_write_org(organization_id));

drop policy if exists "staff update ads settings" on public.ads_settings;

create policy "staff update ads settings" on public.ads_settings
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete ads settings" on public.ads_settings;

create policy "staff delete ads settings" on public.ads_settings
  for delete to authenticated using (public.can_write_org(organization_id));

drop policy if exists "members read ads uploads" on public.ads_uploads;

create policy "members read ads uploads" on public.ads_uploads
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "staff insert ads uploads" on public.ads_uploads;

create policy "staff insert ads uploads" on public.ads_uploads
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));

drop policy if exists "staff delete ads uploads" on public.ads_uploads;

create policy "staff delete ads uploads" on public.ads_uploads
  for delete to authenticated using (public.can_write_org(organization_id));

drop policy if exists "members read ads lines" on public.ads_lines;

create policy "members read ads lines" on public.ads_lines
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "staff insert ads lines" on public.ads_lines;

create policy "staff insert ads lines" on public.ads_lines
  for insert to authenticated with check (public.can_write_org(organization_id));

drop policy if exists "staff delete ads lines" on public.ads_lines;

create policy "staff delete ads lines" on public.ads_lines
  for delete to authenticated using (public.can_write_org(organization_id));

drop policy if exists "members read ads reports" on public.ads_reports;

create policy "members read ads reports" on public.ads_reports
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "staff insert ads reports" on public.ads_reports;

create policy "staff insert ads reports" on public.ads_reports
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));

drop policy if exists "staff update ads reports" on public.ads_reports;

create policy "staff update ads reports" on public.ads_reports
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete ads reports" on public.ads_reports;

create policy "staff delete ads reports" on public.ads_reports
  for delete to authenticated using (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants: uploads and lines are replaced (deleted and added), never edited.
-- The identity columns of settings and reports never change.
-- ---------------------------------------------------------------------------
revoke all on public.ads_settings, public.ads_uploads, public.ads_lines, public.ads_reports from anon, authenticated;

grant select, insert, delete on public.ads_settings, public.ads_uploads, public.ads_lines, public.ads_reports to authenticated;

grant update (settings, updated_by, updated_at) on public.ads_settings to authenticated;

grant update (report, inputs_hash, ai_model, created_by, updated_at) on public.ads_reports to authenticated;
$elevanx$);
-- ===================== STEP 3 of 4 END =====================

-- ===================== STEP 4 of 4 START (Remove the temporary helper again) =====================
drop schema if exists elevanx_setup cascade;
-- ===================== STEP 4 of 4 END =====================
