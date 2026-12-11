-- ElevanX: Pricing & Market Intelligence database update in 4 small steps
--
-- For SQL tools that run one command at a time and reject CREATE POLICY
-- (errors like "Expected: an object type after CREATE").
-- It applies supabase/migrations/20261211300000_pricing_intelligence.sql,
-- unchanged, through a temporary helper that step 4 deletes.
-- Needs the Product Intelligence update first (2026-12-11-product-intelligence-4-steps.sql).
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

-- ===================== STEP 3 of 4 START (Run the whole Pricing & Market Intelligence update in one go) =====================
select elevanx_setup.run($elevanx$
-- Pricing & Market Intelligence agent
-- pricing_settings: one row per organization with the editable Amazon and
--   Flipkart fee tables, the target margin and the shipping zone used for
--   estimates. Without a row the app uses its built-in default (assumed) rates.
-- pricing_costs: what a SKU costs the brand (unit, packaging, other), per brand
--   and SKU, so it carries over to new uploads of the same sheet.
-- competitor_prices: competitor prices typed in or uploaded from a CSV by the
--   team. Nothing is scraped from a marketplace.
-- pricing_reports: Claude's competitive positioning report for one analysed
--   SKU sheet. All the maths is plain code; Claude only interprets it.
--
-- Written without triggers, DO blocks or new types so every statement can be
-- run on its own in the Supabase SQL editor (see supabase/sql-editor/).
-- Same tenant model as the other tables: organization_id on every row, RLS,
-- and composite foreign keys so a row can't point at another tenant's data.
-- SKUs are stored trimmed and upper-cased (normalizeSku in the app).

create table public.pricing_settings (
  organization_id uuid primary key references public.organizations (id) on delete cascade,
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.pricing_costs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  sku text not null check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  -- Per unit, in rupees, excluding GST.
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

create index competitor_prices_brand_sku_idx on public.competitor_prices (brand_id, sku);

create table public.pricing_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  run_id uuid not null unique,
  report jsonb not null check (jsonb_typeof(report) = 'object'),
  -- Hash of the numbers Claude saw, so the page can tell when they changed.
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

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.pricing_settings enable row level security;

alter table public.pricing_costs enable row level security;

alter table public.competitor_prices enable row level security;

alter table public.pricing_reports enable row level security;

create policy "members read pricing settings" on public.pricing_settings
  for select to authenticated using (public.is_org_member(organization_id));

create policy "staff insert pricing settings" on public.pricing_settings
  for insert to authenticated with check (public.can_write_org(organization_id));

create policy "staff update pricing settings" on public.pricing_settings
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

create policy "staff delete pricing settings" on public.pricing_settings
  for delete to authenticated using (public.can_write_org(organization_id));

create policy "members read pricing costs" on public.pricing_costs
  for select to authenticated using (public.is_org_member(organization_id));

create policy "staff insert pricing costs" on public.pricing_costs
  for insert to authenticated with check (public.can_write_org(organization_id));

create policy "staff update pricing costs" on public.pricing_costs
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

create policy "staff delete pricing costs" on public.pricing_costs
  for delete to authenticated using (public.can_write_org(organization_id));

create policy "members read competitor prices" on public.competitor_prices
  for select to authenticated using (public.is_org_member(organization_id));

create policy "staff insert competitor prices" on public.competitor_prices
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));

create policy "staff delete competitor prices" on public.competitor_prices
  for delete to authenticated using (public.can_write_org(organization_id));

create policy "members read pricing reports" on public.pricing_reports
  for select to authenticated using (public.is_org_member(organization_id));

create policy "staff insert pricing reports" on public.pricing_reports
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));

create policy "staff update pricing reports" on public.pricing_reports
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

create policy "staff delete pricing reports" on public.pricing_reports
  for delete to authenticated using (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants: the identity columns (organization, brand, run, SKU) never change.
-- Competitor prices are replaced (deleted and added), never edited.
-- ---------------------------------------------------------------------------
revoke all on public.pricing_settings, public.pricing_costs, public.competitor_prices, public.pricing_reports from anon, authenticated;

grant select, insert, delete on public.pricing_settings, public.pricing_costs, public.competitor_prices, public.pricing_reports to authenticated;

grant update (settings, updated_by, updated_at) on public.pricing_settings to authenticated;

grant update (unit_cost, packaging_cost, other_cost, updated_by, updated_at) on public.pricing_costs to authenticated;

grant update (report, inputs_hash, ai_model, created_by, updated_at) on public.pricing_reports to authenticated;
$elevanx$);
-- ===================== STEP 3 of 4 END =====================

-- ===================== STEP 4 of 4 START (Remove the temporary helper again) =====================
drop schema elevanx_setup cascade;
-- ===================== STEP 4 of 4 END =====================
