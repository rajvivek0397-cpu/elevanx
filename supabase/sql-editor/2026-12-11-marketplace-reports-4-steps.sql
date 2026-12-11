-- ElevanX: Marketplace reports database update in 4 small steps
--
-- Adds the tables that hold the Amazon and Flipkart seller reports you
-- upload for the Brand Health Audit (listings and sales/business reports).
-- For SQL tools that run one command at a time and reject CREATE POLICY
-- (errors like "Expected: an object type after CREATE").
-- It applies supabase/migrations/20261211600000_marketplace_reports.sql,
-- unchanged, through a temporary helper that step 4 deletes.
-- Needs the earlier updates first (it only uses the brands table).
-- Safe to run again: everything uses IF NOT EXISTS, so a second run
-- changes nothing.
--
-- For each step, in order: copy only the lines between START and END,
-- paste them into an empty query box, press Run, wait for Success.
-- Step 3 is long: copy all of it, down to the line that ends in ");".

-- ===================== STEP 1 of 4 START (Make a private, temporary helper area (nobody but you can use it)) =====================
create schema if not exists elevanx_setup;
-- ===================== STEP 1 of 4 END =====================

-- ===================== STEP 2 of 4 START (Add a small helper that runs the update) =====================
create or replace function elevanx_setup.run(q text) returns void language plpgsql as $$ begin execute q; end $$;
-- ===================== STEP 2 of 4 END =====================

-- ===================== STEP 3 of 4 START (Run the whole Marketplace reports update in one go) =====================
select elevanx_setup.run($elevanx$
-- Marketplace reports for the Brand Health Audit
-- marketplace_report_uploads: one row per uploaded Amazon or Flipkart seller
--   report. kind = 'listings' (active / all listings, suppressed listings,
--   Flipkart listing export) or 'sales' (Amazon business report, Flipkart
--   sales or orders report). Nothing comes from a live marketplace API.
--   A new report of the same marketplace and kind replaces the older one
--   (the app deletes the old upload, and its lines go with it).
-- marketplace_listings: one row per listing: SKU, ASIN/FSN, price, MRP,
--   quantity and a normalised status (active, out of stock, suppressed...).
-- marketplace_sales: one row per SKU with its totals for the report period
--   (units, sales in rupees, sessions, buy box share).
-- The audit works out sales leakage in rupees from these with plain code.
--
-- Safe to run more than once: tables and indexes use IF NOT EXISTS, and
-- policies are dropped and created again. No triggers, DO blocks or new
-- types, so it also runs through the 4-step file in supabase/sql-editor/.
-- Same tenant model as the other tables: organization_id on every row, RLS,
-- and composite foreign keys so a row can't point at another tenant's data.
-- SKUs are stored trimmed and upper-cased (normalizeSku in the app).

create table if not exists public.marketplace_report_uploads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  marketplace text not null check (marketplace in ('amazon', 'flipkart')),
  kind text not null check (kind in ('listings', 'sales')),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 200),
  row_count integer not null check (row_count >= 0),
  sku_count integer not null check (sku_count >= 0),
  -- Sales reports: the days the totals cover. Listings: the report date.
  period_start date,
  period_end date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint marketplace_report_uploads_id_org_key unique (id, organization_id),
  constraint marketplace_report_uploads_period check (period_start is null or period_end is null or period_start <= period_end),
  constraint marketplace_report_uploads_sales_period check (kind = 'listings' or (period_start is not null and period_end is not null)),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists marketplace_report_uploads_brand_idx
  on public.marketplace_report_uploads (brand_id, marketplace, kind, created_at desc);

create table if not exists public.marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  marketplace text not null check (marketplace in ('amazon', 'flipkart')),
  sku text not null check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  -- ASIN on Amazon, FSN on Flipkart.
  listing_id text check (listing_id is null or char_length(listing_id) <= 40),
  title text check (title is null or char_length(title) <= 300),
  price numeric(12, 2) check (price is null or price >= 0),
  mrp numeric(12, 2) check (mrp is null or mrp >= 0),
  quantity integer check (quantity is null or quantity between 0 and 10000000),
  status text not null check (status in ('active', 'out_of_stock', 'suppressed', 'inactive', 'blocked', 'incomplete')),
  -- The marketplace's own words for the status or the reason it is not live.
  status_detail text check (status_detail is null or char_length(status_detail) <= 300),
  created_at timestamptz not null default now(),
  foreign key (upload_id, organization_id)
    references public.marketplace_report_uploads (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists marketplace_listings_brand_idx on public.marketplace_listings (brand_id, marketplace, sku);

create index if not exists marketplace_listings_upload_idx on public.marketplace_listings (upload_id);

create table if not exists public.marketplace_sales (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  marketplace text not null check (marketplace in ('amazon', 'flipkart')),
  sku text not null check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  listing_id text check (listing_id is null or char_length(listing_id) <= 40),
  title text check (title is null or char_length(title) <= 300),
  units integer not null check (units between 0 and 100000000),
  -- Sales in rupees for the period, when the report has it.
  revenue numeric(14, 2) check (revenue is null or revenue >= 0),
  sessions integer check (sessions is null or sessions >= 0),
  page_views integer check (page_views is null or page_views >= 0),
  -- Amazon "Featured Offer (Buy Box) Percentage".
  buy_box_pct numeric(5, 2) check (buy_box_pct is null or buy_box_pct between 0 and 100),
  created_at timestamptz not null default now(),
  foreign key (upload_id, organization_id)
    references public.marketplace_report_uploads (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists marketplace_sales_brand_idx on public.marketplace_sales (brand_id, marketplace, sku);

create index if not exists marketplace_sales_upload_idx on public.marketplace_sales (upload_id);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.marketplace_report_uploads enable row level security;

alter table public.marketplace_listings enable row level security;

alter table public.marketplace_sales enable row level security;

drop policy if exists "members read marketplace uploads" on public.marketplace_report_uploads;

create policy "members read marketplace uploads" on public.marketplace_report_uploads
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "staff insert marketplace uploads" on public.marketplace_report_uploads;

create policy "staff insert marketplace uploads" on public.marketplace_report_uploads
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));

drop policy if exists "staff delete marketplace uploads" on public.marketplace_report_uploads;

create policy "staff delete marketplace uploads" on public.marketplace_report_uploads
  for delete to authenticated using (public.can_write_org(organization_id));

drop policy if exists "members read marketplace listings" on public.marketplace_listings;

create policy "members read marketplace listings" on public.marketplace_listings
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "staff insert marketplace listings" on public.marketplace_listings;

create policy "staff insert marketplace listings" on public.marketplace_listings
  for insert to authenticated with check (public.can_write_org(organization_id));

drop policy if exists "staff delete marketplace listings" on public.marketplace_listings;

create policy "staff delete marketplace listings" on public.marketplace_listings
  for delete to authenticated using (public.can_write_org(organization_id));

drop policy if exists "members read marketplace sales" on public.marketplace_sales;

create policy "members read marketplace sales" on public.marketplace_sales
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "staff insert marketplace sales" on public.marketplace_sales;

create policy "staff insert marketplace sales" on public.marketplace_sales
  for insert to authenticated with check (public.can_write_org(organization_id));

drop policy if exists "staff delete marketplace sales" on public.marketplace_sales;

create policy "staff delete marketplace sales" on public.marketplace_sales
  for delete to authenticated using (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants: uploads and their lines are replaced (deleted and added), never edited.
-- ---------------------------------------------------------------------------
revoke all on public.marketplace_report_uploads, public.marketplace_listings, public.marketplace_sales from anon, authenticated;

grant select, insert, delete on public.marketplace_report_uploads, public.marketplace_listings, public.marketplace_sales to authenticated;
$elevanx$);
-- ===================== STEP 3 of 4 END =====================

-- ===================== STEP 4 of 4 START (Remove the temporary helper again) =====================
drop schema if exists elevanx_setup cascade;
-- ===================== STEP 4 of 4 END =====================
