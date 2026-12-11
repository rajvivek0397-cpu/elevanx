-- ElevanX: Inventory & Warehouse database update in 4 small steps
--
-- For SQL tools that run one command at a time and reject CREATE POLICY
-- (errors like "Expected: an object type after CREATE").
-- It applies supabase/migrations/20261211500000_inventory.sql,
-- unchanged, through a temporary helper that step 4 deletes.
-- Needs the earlier updates first (it only uses the brands table).
--
-- For each step, in order: copy only the lines between START and END,
-- paste them into an empty query box, press Run, wait for Success.
-- Step 3 is long: copy all of it, down to the line that ends in ");".
-- If step 3 says something "already exists", the update was done before:
-- just run step 4.

-- ===================== STEP 1 of 4 START (Make a private, temporary helper area (nobody but you can use it)) =====================
create schema if not exists elevanx_setup;
-- ===================== STEP 1 of 4 END =====================

-- ===================== STEP 2 of 4 START (Add a small helper that runs the update) =====================
create or replace function elevanx_setup.run(q text) returns void language plpgsql as $$ begin execute q; end $$;
-- ===================== STEP 2 of 4 END =====================

-- ===================== STEP 3 of 4 START (Run the whole Inventory & Warehouse update in one go) =====================
select elevanx_setup.run($elevanx$
-- Inventory & Warehouse agent
-- inventory_settings: one row per brand with the reorder rules (lead time,
--   safety stock, target cover, FBA cover...). Without a row the app uses its
--   built-in defaults.
-- inventory_uploads: one row per uploaded file: a stock report (Amazon FBA,
--   Flipkart, own warehouse) or a sales history. Nothing comes from a live
--   marketplace API.
-- inventory_stock: the stock lines of a stock report. A new stock report from
--   the same place replaces the older one (the app deletes the old upload).
-- inventory_sales: units sold per SKU, channel and day (or week), used for the
--   demand forecast and days of cover.
-- inventory_reports: Claude's inventory summary for a brand. All the maths is
--   plain code; Claude only interprets it.
--
-- Written without triggers, DO blocks or new types so every statement can be
-- run on its own in the Supabase SQL editor (see supabase/sql-editor/).
-- Same tenant model as the other tables: organization_id on every row, RLS,
-- and composite foreign keys so a row can't point at another tenant's data.
-- SKUs are stored trimmed and upper-cased (normalizeSku in the app).

create table public.inventory_settings (
  brand_id uuid primary key,
  organization_id uuid not null,
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create table public.inventory_uploads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  kind text not null check (kind in ('stock', 'sales')),
  -- Stock: where the stock sits. Sales: the channel, or 'mixed' when the file has a channel column.
  source text not null check (source in ('amazon', 'flipkart', 'warehouse', 'website', 'other', 'mixed')),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 200),
  row_count integer not null check (row_count >= 0),
  sku_count integer not null check (sku_count >= 0),
  -- Stock: the date the stock was counted. Sales: first and last day in the file.
  as_of date,
  period_start date,
  period_end date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint inventory_uploads_id_org_key unique (id, organization_id),
  constraint inventory_uploads_period check (period_start is null or period_end is null or period_start <= period_end),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index inventory_uploads_brand_idx on public.inventory_uploads (brand_id, kind, created_at desc);

create table public.inventory_stock (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  source text not null check (source in ('amazon', 'flipkart', 'warehouse', 'other')),
  -- Fulfilment centre, warehouse or bin, when the report has one.
  location text check (location is null or char_length(location) <= 120),
  sku text not null check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  name text check (name is null or char_length(name) <= 300),
  available integer not null check (available >= 0),
  inbound integer not null default 0 check (inbound >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  unsellable integer not null default 0 check (unsellable >= 0),
  -- Units by age, from an inventory age report. Null when the report has no ages.
  age_0_90 integer check (age_0_90 is null or age_0_90 >= 0),
  age_91_180 integer check (age_91_180 is null or age_91_180 >= 0),
  age_181_365 integer check (age_181_365 is null or age_181_365 >= 0),
  age_365_plus integer check (age_365_plus is null or age_365_plus >= 0),
  -- Own warehouse: when the batch came in, and the system vs physical count.
  received_on date,
  book_qty integer check (book_qty is null or book_qty >= 0),
  counted_qty integer check (counted_qty is null or counted_qty >= 0),
  -- Optional per-SKU details from the sheet (rupees per unit, excluding GST).
  unit_cost numeric(12, 2) check (unit_cost is null or unit_cost >= 0),
  lead_time_days integer check (lead_time_days is null or lead_time_days between 0 and 365),
  moq integer check (moq is null or moq between 1 and 1000000),
  created_at timestamptz not null default now(),
  foreign key (upload_id, organization_id)
    references public.inventory_uploads (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index inventory_stock_brand_sku_idx on public.inventory_stock (brand_id, sku);

create index inventory_stock_upload_idx on public.inventory_stock (upload_id);

create table public.inventory_sales (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  sku text not null check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  channel text not null check (channel in ('amazon', 'flipkart', 'website', 'other')),
  sold_on date not null,
  units integer not null check (units between 0 and 10000000),
  created_at timestamptz not null default now(),
  foreign key (upload_id, organization_id)
    references public.inventory_uploads (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index inventory_sales_brand_day_idx on public.inventory_sales (brand_id, sold_on);

create index inventory_sales_upload_idx on public.inventory_sales (upload_id);

create table public.inventory_reports (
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
alter table public.inventory_settings enable row level security;

alter table public.inventory_uploads enable row level security;

alter table public.inventory_stock enable row level security;

alter table public.inventory_sales enable row level security;

alter table public.inventory_reports enable row level security;

create policy "members read inventory settings" on public.inventory_settings
  for select to authenticated using (public.is_org_member(organization_id));

create policy "staff insert inventory settings" on public.inventory_settings
  for insert to authenticated with check (public.can_write_org(organization_id));

create policy "staff update inventory settings" on public.inventory_settings
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

create policy "staff delete inventory settings" on public.inventory_settings
  for delete to authenticated using (public.can_write_org(organization_id));

create policy "members read inventory uploads" on public.inventory_uploads
  for select to authenticated using (public.is_org_member(organization_id));

create policy "staff insert inventory uploads" on public.inventory_uploads
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));

create policy "staff delete inventory uploads" on public.inventory_uploads
  for delete to authenticated using (public.can_write_org(organization_id));

create policy "members read inventory stock" on public.inventory_stock
  for select to authenticated using (public.is_org_member(organization_id));

create policy "staff insert inventory stock" on public.inventory_stock
  for insert to authenticated with check (public.can_write_org(organization_id));

create policy "staff delete inventory stock" on public.inventory_stock
  for delete to authenticated using (public.can_write_org(organization_id));

create policy "members read inventory sales" on public.inventory_sales
  for select to authenticated using (public.is_org_member(organization_id));

create policy "staff insert inventory sales" on public.inventory_sales
  for insert to authenticated with check (public.can_write_org(organization_id));

create policy "staff delete inventory sales" on public.inventory_sales
  for delete to authenticated using (public.can_write_org(organization_id));

create policy "members read inventory reports" on public.inventory_reports
  for select to authenticated using (public.is_org_member(organization_id));

create policy "staff insert inventory reports" on public.inventory_reports
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));

create policy "staff update inventory reports" on public.inventory_reports
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

create policy "staff delete inventory reports" on public.inventory_reports
  for delete to authenticated using (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants: uploads, stock lines and sales lines are replaced (deleted and
-- added), never edited. The identity columns of settings and reports never change.
-- ---------------------------------------------------------------------------
revoke all on public.inventory_settings, public.inventory_uploads, public.inventory_stock, public.inventory_sales, public.inventory_reports from anon, authenticated;

grant select, insert, delete on public.inventory_settings, public.inventory_uploads, public.inventory_stock, public.inventory_sales, public.inventory_reports to authenticated;

grant update (settings, updated_by, updated_at) on public.inventory_settings to authenticated;

grant update (report, inputs_hash, ai_model, created_by, updated_at) on public.inventory_reports to authenticated;
$elevanx$);
-- ===================== STEP 3 of 4 END =====================

-- ===================== STEP 4 of 4 START (Remove the temporary helper again) =====================
drop schema elevanx_setup cascade;
-- ===================== STEP 4 of 4 END =====================
