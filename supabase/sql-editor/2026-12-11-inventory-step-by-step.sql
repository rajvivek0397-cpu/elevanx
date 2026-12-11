-- ElevanX: Inventory & Warehouse database update, ONE COMMAND AT A TIME
--
-- Use this only if your SQL tool says "Only singular query allowed" or
-- "Expected: an SQL statement" and the 4-step file didn't work for you.
-- It is the same as supabase/migrations/20261211500000_inventory.sql,
-- split into 36 single commands. Needs the earlier updates first (it only uses the brands table).
--
-- For each step below, in order:
--   1. Copy only the lines between "STEP x START" and "STEP x END".
--   2. Paste them into an empty query box and press Run.
--   3. Wait for "Success", clear the box, and go to the next step.
-- If a step says "already exists", it was done before: skip to the next one.

-- ===================== STEP 1 of 36 START =====================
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
-- ===================== STEP 1 of 36 END =======================

-- ===================== STEP 2 of 36 START =====================
create table public.inventory_uploads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  kind text not null check (kind in ('stock', 'sales')),
  source text not null check (source in ('amazon', 'flipkart', 'warehouse', 'website', 'other', 'mixed')),
  file_name text not null check (char_length(btrim(file_name)) between 1 and 200),
  row_count integer not null check (row_count >= 0),
  sku_count integer not null check (sku_count >= 0),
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
-- ===================== STEP 2 of 36 END =======================

-- ===================== STEP 3 of 36 START =====================
create index inventory_uploads_brand_idx on public.inventory_uploads (brand_id, kind, created_at desc);
-- ===================== STEP 3 of 36 END =======================

-- ===================== STEP 4 of 36 START =====================
create table public.inventory_stock (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  source text not null check (source in ('amazon', 'flipkart', 'warehouse', 'other')),
  location text check (location is null or char_length(location) <= 120),
  sku text not null check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  name text check (name is null or char_length(name) <= 300),
  available integer not null check (available >= 0),
  inbound integer not null default 0 check (inbound >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  unsellable integer not null default 0 check (unsellable >= 0),
  age_0_90 integer check (age_0_90 is null or age_0_90 >= 0),
  age_91_180 integer check (age_91_180 is null or age_91_180 >= 0),
  age_181_365 integer check (age_181_365 is null or age_181_365 >= 0),
  age_365_plus integer check (age_365_plus is null or age_365_plus >= 0),
  received_on date,
  book_qty integer check (book_qty is null or book_qty >= 0),
  counted_qty integer check (counted_qty is null or counted_qty >= 0),
  unit_cost numeric(12, 2) check (unit_cost is null or unit_cost >= 0),
  lead_time_days integer check (lead_time_days is null or lead_time_days between 0 and 365),
  moq integer check (moq is null or moq between 1 and 1000000),
  created_at timestamptz not null default now(),
  foreign key (upload_id, organization_id)
    references public.inventory_uploads (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
-- ===================== STEP 4 of 36 END =======================

-- ===================== STEP 5 of 36 START =====================
create index inventory_stock_brand_sku_idx on public.inventory_stock (brand_id, sku);
-- ===================== STEP 5 of 36 END =======================

-- ===================== STEP 6 of 36 START =====================
create index inventory_stock_upload_idx on public.inventory_stock (upload_id);
-- ===================== STEP 6 of 36 END =======================

-- ===================== STEP 7 of 36 START =====================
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
-- ===================== STEP 7 of 36 END =======================

-- ===================== STEP 8 of 36 START =====================
create index inventory_sales_brand_day_idx on public.inventory_sales (brand_id, sold_on);
-- ===================== STEP 8 of 36 END =======================

-- ===================== STEP 9 of 36 START =====================
create index inventory_sales_upload_idx on public.inventory_sales (upload_id);
-- ===================== STEP 9 of 36 END =======================

-- ===================== STEP 10 of 36 START =====================
create table public.inventory_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null unique,
  report jsonb not null check (jsonb_typeof(report) = 'object'),
  inputs_hash text not null check (char_length(inputs_hash) = 64),
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
-- ===================== STEP 10 of 36 END =======================

-- ===================== STEP 11 of 36 START =====================
alter table public.inventory_settings enable row level security;
-- ===================== STEP 11 of 36 END =======================

-- ===================== STEP 12 of 36 START =====================
alter table public.inventory_uploads enable row level security;
-- ===================== STEP 12 of 36 END =======================

-- ===================== STEP 13 of 36 START =====================
alter table public.inventory_stock enable row level security;
-- ===================== STEP 13 of 36 END =======================

-- ===================== STEP 14 of 36 START =====================
alter table public.inventory_sales enable row level security;
-- ===================== STEP 14 of 36 END =======================

-- ===================== STEP 15 of 36 START =====================
alter table public.inventory_reports enable row level security;
-- ===================== STEP 15 of 36 END =======================

-- ===================== STEP 16 of 36 START =====================
create policy "members read inventory settings" on public.inventory_settings
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 16 of 36 END =======================

-- ===================== STEP 17 of 36 START =====================
create policy "staff insert inventory settings" on public.inventory_settings
  for insert to authenticated with check (public.can_write_org(organization_id));
-- ===================== STEP 17 of 36 END =======================

-- ===================== STEP 18 of 36 START =====================
create policy "staff update inventory settings" on public.inventory_settings
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
-- ===================== STEP 18 of 36 END =======================

-- ===================== STEP 19 of 36 START =====================
create policy "staff delete inventory settings" on public.inventory_settings
  for delete to authenticated using (public.can_write_org(organization_id));
-- ===================== STEP 19 of 36 END =======================

-- ===================== STEP 20 of 36 START =====================
create policy "members read inventory uploads" on public.inventory_uploads
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 20 of 36 END =======================

-- ===================== STEP 21 of 36 START =====================
create policy "staff insert inventory uploads" on public.inventory_uploads
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));
-- ===================== STEP 21 of 36 END =======================

-- ===================== STEP 22 of 36 START =====================
create policy "staff delete inventory uploads" on public.inventory_uploads
  for delete to authenticated using (public.can_write_org(organization_id));
-- ===================== STEP 22 of 36 END =======================

-- ===================== STEP 23 of 36 START =====================
create policy "members read inventory stock" on public.inventory_stock
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 23 of 36 END =======================

-- ===================== STEP 24 of 36 START =====================
create policy "staff insert inventory stock" on public.inventory_stock
  for insert to authenticated with check (public.can_write_org(organization_id));
-- ===================== STEP 24 of 36 END =======================

-- ===================== STEP 25 of 36 START =====================
create policy "staff delete inventory stock" on public.inventory_stock
  for delete to authenticated using (public.can_write_org(organization_id));
-- ===================== STEP 25 of 36 END =======================

-- ===================== STEP 26 of 36 START =====================
create policy "members read inventory sales" on public.inventory_sales
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 26 of 36 END =======================

-- ===================== STEP 27 of 36 START =====================
create policy "staff insert inventory sales" on public.inventory_sales
  for insert to authenticated with check (public.can_write_org(organization_id));
-- ===================== STEP 27 of 36 END =======================

-- ===================== STEP 28 of 36 START =====================
create policy "staff delete inventory sales" on public.inventory_sales
  for delete to authenticated using (public.can_write_org(organization_id));
-- ===================== STEP 28 of 36 END =======================

-- ===================== STEP 29 of 36 START =====================
create policy "members read inventory reports" on public.inventory_reports
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 29 of 36 END =======================

-- ===================== STEP 30 of 36 START =====================
create policy "staff insert inventory reports" on public.inventory_reports
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));
-- ===================== STEP 30 of 36 END =======================

-- ===================== STEP 31 of 36 START =====================
create policy "staff update inventory reports" on public.inventory_reports
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
-- ===================== STEP 31 of 36 END =======================

-- ===================== STEP 32 of 36 START =====================
create policy "staff delete inventory reports" on public.inventory_reports
  for delete to authenticated using (public.can_write_org(organization_id));
-- ===================== STEP 32 of 36 END =======================

-- ===================== STEP 33 of 36 START =====================
revoke all on public.inventory_settings, public.inventory_uploads, public.inventory_stock, public.inventory_sales, public.inventory_reports from anon, authenticated;
-- ===================== STEP 33 of 36 END =======================

-- ===================== STEP 34 of 36 START =====================
grant select, insert, delete on public.inventory_settings, public.inventory_uploads, public.inventory_stock, public.inventory_sales, public.inventory_reports to authenticated;
-- ===================== STEP 34 of 36 END =======================

-- ===================== STEP 35 of 36 START =====================
grant update (settings, updated_by, updated_at) on public.inventory_settings to authenticated;
-- ===================== STEP 35 of 36 END =======================

-- ===================== STEP 36 of 36 START =====================
grant update (report, inputs_hash, ai_model, created_by, updated_at) on public.inventory_reports to authenticated;;
-- ===================== STEP 36 of 36 END =======================
