-- ElevanX: Pricing & Market Intelligence database update, ONE COMMAND AT A TIME
--
-- Use this only if your SQL tool says "Only singular query allowed" or
-- "Expected: an SQL statement" and the 4-step file didn't work for you.
-- It is the same as supabase/migrations/20261211300000_pricing_intelligence.sql,
-- split into 29 single commands. Needs the Product Intelligence update first.
--
-- For each step below, in order:
--   1. Copy only the lines between "STEP x START" and "STEP x END".
--   2. Paste them into an empty query box and press Run.
--   3. Wait for "Success", clear the box, and go to the next step.
-- If a step says "already exists", it was done before: skip to the next one.

-- ===================== STEP 1 of 29 START =====================
create table public.pricing_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- ===================== STEP 1 of 29 END =======================

-- ===================== STEP 2 of 29 START =====================
create table public.pricing_costs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  sku text not null check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  unit_cost numeric(12, 2) not null check (unit_cost >= 0),
  packaging_cost numeric(12, 2) not null default 0 check (packaging_cost >= 0),
  other_cost numeric(12, 2) not null default 0 check (other_cost >= 0),
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pricing_costs_brand_sku_key unique (brand_id, sku),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
-- ===================== STEP 2 of 29 END =======================

-- ===================== STEP 3 of 29 START =====================
create table public.competitor_prices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  sku text not null check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  marketplace text not null check (marketplace in ('amazon', 'flipkart', 'website', 'other')),
  competitor text not null check (char_length(btrim(competitor)) between 1 and 120),
  product text check (product is null or char_length(product) <= 300),
  price numeric(12, 2) not null check (price > 0 and price < 10000000),
  url text check (url is null or (char_length(url) <= 1000 and url ~* '^https?://')),
  observed_on date not null default current_date,
  source text not null default 'manual' check (source in ('manual', 'csv')),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
-- ===================== STEP 3 of 29 END =======================

-- ===================== STEP 4 of 29 START =====================
create index competitor_prices_brand_sku_idx on public.competitor_prices (brand_id, sku);
-- ===================== STEP 4 of 29 END =======================

-- ===================== STEP 5 of 29 START =====================
create table public.pricing_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  run_id uuid not null unique,
  report jsonb not null check (jsonb_typeof(report) = 'object'),
  inputs_hash text not null check (char_length(inputs_hash) = 64),
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (run_id, organization_id)
    references public.product_intelligence_runs (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
-- ===================== STEP 5 of 29 END =======================

-- ===================== STEP 6 of 29 START =====================
alter table public.pricing_settings enable row level security;
-- ===================== STEP 6 of 29 END =======================

-- ===================== STEP 7 of 29 START =====================
alter table public.pricing_costs enable row level security;
-- ===================== STEP 7 of 29 END =======================

-- ===================== STEP 8 of 29 START =====================
alter table public.competitor_prices enable row level security;
-- ===================== STEP 8 of 29 END =======================

-- ===================== STEP 9 of 29 START =====================
alter table public.pricing_reports enable row level security;
-- ===================== STEP 9 of 29 END =======================

-- ===================== STEP 10 of 29 START =====================
create policy "members read pricing settings" on public.pricing_settings
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 10 of 29 END =======================

-- ===================== STEP 11 of 29 START =====================
create policy "staff insert pricing settings" on public.pricing_settings
  for insert to authenticated with check (public.can_write_org(organization_id));
-- ===================== STEP 11 of 29 END =======================

-- ===================== STEP 12 of 29 START =====================
create policy "staff update pricing settings" on public.pricing_settings
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
-- ===================== STEP 12 of 29 END =======================

-- ===================== STEP 13 of 29 START =====================
create policy "staff delete pricing settings" on public.pricing_settings
  for delete to authenticated using (public.can_write_org(organization_id));
-- ===================== STEP 13 of 29 END =======================

-- ===================== STEP 14 of 29 START =====================
create policy "members read pricing costs" on public.pricing_costs
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 14 of 29 END =======================

-- ===================== STEP 15 of 29 START =====================
create policy "staff insert pricing costs" on public.pricing_costs
  for insert to authenticated with check (public.can_write_org(organization_id));
-- ===================== STEP 15 of 29 END =======================

-- ===================== STEP 16 of 29 START =====================
create policy "staff update pricing costs" on public.pricing_costs
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
-- ===================== STEP 16 of 29 END =======================

-- ===================== STEP 17 of 29 START =====================
create policy "staff delete pricing costs" on public.pricing_costs
  for delete to authenticated using (public.can_write_org(organization_id));
-- ===================== STEP 17 of 29 END =======================

-- ===================== STEP 18 of 29 START =====================
create policy "members read competitor prices" on public.competitor_prices
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 18 of 29 END =======================

-- ===================== STEP 19 of 29 START =====================
create policy "staff insert competitor prices" on public.competitor_prices
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));
-- ===================== STEP 19 of 29 END =======================

-- ===================== STEP 20 of 29 START =====================
create policy "staff delete competitor prices" on public.competitor_prices
  for delete to authenticated using (public.can_write_org(organization_id));
-- ===================== STEP 20 of 29 END =======================

-- ===================== STEP 21 of 29 START =====================
create policy "members read pricing reports" on public.pricing_reports
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 21 of 29 END =======================

-- ===================== STEP 22 of 29 START =====================
create policy "staff insert pricing reports" on public.pricing_reports
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));
-- ===================== STEP 22 of 29 END =======================

-- ===================== STEP 23 of 29 START =====================
create policy "staff update pricing reports" on public.pricing_reports
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
-- ===================== STEP 23 of 29 END =======================

-- ===================== STEP 24 of 29 START =====================
create policy "staff delete pricing reports" on public.pricing_reports
  for delete to authenticated using (public.can_write_org(organization_id));
-- ===================== STEP 24 of 29 END =======================

-- ===================== STEP 25 of 29 START =====================
revoke all on public.pricing_settings, public.pricing_costs, public.competitor_prices, public.pricing_reports from anon, authenticated;
-- ===================== STEP 25 of 29 END =======================

-- ===================== STEP 26 of 29 START =====================
grant select, insert, delete on public.pricing_settings, public.pricing_costs, public.competitor_prices, public.pricing_reports to authenticated;
-- ===================== STEP 26 of 29 END =======================

-- ===================== STEP 27 of 29 START =====================
grant update (settings, updated_by, updated_at) on public.pricing_settings to authenticated;
-- ===================== STEP 27 of 29 END =======================

-- ===================== STEP 28 of 29 START =====================
grant update (unit_cost, packaging_cost, other_cost, updated_by, updated_at) on public.pricing_costs to authenticated;
-- ===================== STEP 28 of 29 END =======================

-- ===================== STEP 29 of 29 START =====================
grant update (report, inputs_hash, ai_model, created_by, updated_at) on public.pricing_reports to authenticated;
-- ===================== STEP 29 of 29 END =======================
