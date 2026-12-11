-- ElevanX: Market Research database update in 4 small steps
--
-- For the Supabase SQL Editor (and SQL tools that run one command at a
-- time). It applies supabase/migrations/20261211900000_market_research.sql,
-- unchanged, through a temporary helper that step 4 deletes.
--
-- For each step, in order: copy only the lines between START and END,
-- paste them into an empty query box, press Run, wait for "Success".
-- Step 3 is long: copy all of it, down to the line that ends in ");".
-- No line in this file is longer than 80 characters, so nothing gets cut
-- off when it is copied.
-- Every step is safe to run again: if you're not sure a step worked, just
-- run it once more.

-- ========== STEP 1 of 4 START (make a temporary helper area) ==========
create schema if not exists elevanx_setup;
-- ========== STEP 1 of 4 END ==========

-- ========== STEP 2 of 4 START (add a small helper) ==========
create or replace function elevanx_setup.run(q text)
returns void
language plpgsql
as $$
begin
  execute q;
end
$$;
-- ========== STEP 2 of 4 END ==========

-- ========== STEP 3 of 4 START (the whole Market Research update) ==========
select elevanx_setup.run($elevanx$
-- Market Research agent
-- Summarises category demand and competing listings for a brand's target
-- marketplaces (Amazon.in, Flipkart, Myntra, Nykaa, Meesho, quick commerce
-- and others). No seller account or marketplace API is connected: it works
-- from the brand's category, a research brief typed in by the team, files
-- they upload (competitor listing exports, search term / keyword reports)
-- and data already in ElevanX. Claude can also search the web, and every
-- web finding is saved with its source link.
--
-- market_research_profiles: the research brief per brand (product focus,
--   target marketplaces, price range, known competitors, notes).
-- market_research_uploads: one row per uploaded file.
-- market_competitor_listings: competing listings from an uploaded file
--   (Helium 10 / Jungle Scout exports, a sheet the team filled in...).
-- market_keywords: search terms and their demand from an uploaded file
--   (Amazon Brand Analytics, Search Query Performance, Helium 10...).
-- market_research_reports: Claude's market research report for a brand,
--   with the web sources it used. The maths is plain code.
--
-- Safe to run more than once: tables and indexes use IF NOT EXISTS and
-- every policy is dropped before it is created again. No triggers, DO
-- blocks or new types, so it also runs through the 4-step file in
-- supabase/sql-editor/. No line is longer than 80 characters.
-- Same tenant model as the other tables: organization_id on every row,
-- RLS, and composite foreign keys so a row can't point at another
-- tenant's data.

create table if not exists public.market_research_profiles (
  brand_id uuid primary key,
  organization_id uuid not null,
  focus text check (focus is null or char_length(focus) <= 200),
  target_marketplaces text[] not null default '{amazon,flipkart}'
    check (
      cardinality(target_marketplaces) between 1 and 15
      and target_marketplaces <@ array[
        'amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'meesho',
        'jiomart', 'tata_cliq', 'firstcry', 'blinkit', 'zepto',
        'swiggy_instamart', 'bigbasket', 'own_website', 'other'
      ]::text[]
    ),
  price_min numeric(12, 2)
    check (price_min is null or (price_min >= 0 and price_min < 10000000)),
  price_max numeric(12, 2)
    check (price_max is null or (price_max > 0 and price_max < 10000000)),
  known_competitors text
    check (known_competitors is null or char_length(known_competitors) <= 500),
  notes text check (notes is null or char_length(notes) <= 1000),
  web_research boolean not null default true,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint market_research_profiles_price_range
    check (price_min is null or price_max is null or price_min <= price_max),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create table if not exists public.market_research_uploads (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  kind text not null check (kind in ('competitors', 'keywords')),
  marketplace text not null check (char_length(marketplace) between 2 and 40),
  file_name text not null
    check (char_length(btrim(file_name)) between 1 and 200),
  row_count integer not null check (row_count between 0 and 100000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint market_research_uploads_id_org_key unique (id, organization_id),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists market_research_uploads_brand_idx
  on public.market_research_uploads (brand_id, created_at desc);

create table if not exists public.market_competitor_listings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  marketplace text not null check (char_length(marketplace) between 2 and 40),
  competitor text check (competitor is null or char_length(competitor) <= 120),
  title text check (title is null or char_length(title) <= 300),
  product_id text check (product_id is null or char_length(product_id) <= 64),
  price numeric(12, 2)
    check (price is null or (price > 0 and price < 10000000)),
  mrp numeric(12, 2) check (mrp is null or (mrp > 0 and mrp < 10000000)),
  rating numeric(3, 2) check (rating is null or rating between 0 and 5),
  reviews integer check (reviews is null or reviews between 0 and 100000000),
  -- Best seller rank (lower is better), as shown in the file.
  sales_rank integer
    check (sales_rank is null or sales_rank between 1 and 100000000),
  -- Monthly units and sales as estimated by the tool that made the file.
  monthly_units integer
    check (monthly_units is null or monthly_units between 0 and 100000000),
  monthly_revenue numeric(14, 2)
    check (monthly_revenue is null or monthly_revenue >= 0),
  url text
    check (url is null or (char_length(url) <= 1000 and url ~* '^https?://')),
  created_at timestamptz not null default now(),
  foreign key (upload_id, organization_id)
    references public.market_research_uploads (id, organization_id)
    on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists market_competitor_listings_brand_idx
  on public.market_competitor_listings (brand_id, marketplace);

create index if not exists market_competitor_listings_upload_idx
  on public.market_competitor_listings (upload_id);

create table if not exists public.market_keywords (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  marketplace text not null check (char_length(marketplace) between 2 and 40),
  keyword text not null check (char_length(btrim(keyword)) between 1 and 300),
  -- Searches a month, when the file has them.
  search_volume bigint
    check (search_volume is null or search_volume between 0 and 10000000000),
  -- Amazon Search Frequency Rank (1 = most searched), when the file has it.
  search_rank integer
    check (search_rank is null or search_rank between 1 and 100000000),
  impressions bigint check (impressions is null or impressions >= 0),
  clicks bigint check (clicks is null or clicks >= 0),
  purchases bigint check (purchases is null or purchases >= 0),
  competing_products integer
    check (
      competing_products is null
      or competing_products between 0 and 100000000
    ),
  created_at timestamptz not null default now(),
  foreign key (upload_id, organization_id)
    references public.market_research_uploads (id, organization_id)
    on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists market_keywords_brand_idx
  on public.market_keywords (brand_id, marketplace);

create index if not exists market_keywords_upload_idx
  on public.market_keywords (upload_id);

create table if not exists public.market_research_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null unique,
  report jsonb not null check (jsonb_typeof(report) = 'object'),
  -- Web pages Claude read, as [{ "title": ..., "url": ... }].
  sources jsonb not null default '[]'::jsonb
    check (jsonb_typeof(sources) = 'array'),
  web_research boolean not null default false,
  -- Hash of the brief and numbers Claude saw, so the page can tell when
  -- they changed.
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
alter table public.market_research_profiles enable row level security;

alter table public.market_research_uploads enable row level security;

alter table public.market_competitor_listings enable row level security;

alter table public.market_keywords enable row level security;

alter table public.market_research_reports enable row level security;

-- Research briefs
drop policy if exists "members read research briefs"
  on public.market_research_profiles;

create policy "members read research briefs"
  on public.market_research_profiles
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert research briefs"
  on public.market_research_profiles;

create policy "staff insert research briefs"
  on public.market_research_profiles
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and updated_by = (select auth.uid())
  );

drop policy if exists "staff update research briefs"
  on public.market_research_profiles;

create policy "staff update research briefs"
  on public.market_research_profiles
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (
    public.can_write_org(organization_id)
    and updated_by = (select auth.uid())
  );

drop policy if exists "staff delete research briefs"
  on public.market_research_profiles;

create policy "staff delete research briefs"
  on public.market_research_profiles
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- Uploaded files
drop policy if exists "members read research uploads"
  on public.market_research_uploads;

create policy "members read research uploads"
  on public.market_research_uploads
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert research uploads"
  on public.market_research_uploads;

create policy "staff insert research uploads"
  on public.market_research_uploads
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
  );

drop policy if exists "staff delete research uploads"
  on public.market_research_uploads;

create policy "staff delete research uploads"
  on public.market_research_uploads
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- Competitor listings
drop policy if exists "members read competitor listings"
  on public.market_competitor_listings;

create policy "members read competitor listings"
  on public.market_competitor_listings
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert competitor listings"
  on public.market_competitor_listings;

create policy "staff insert competitor listings"
  on public.market_competitor_listings
  for insert to authenticated
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete competitor listings"
  on public.market_competitor_listings;

create policy "staff delete competitor listings"
  on public.market_competitor_listings
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- Keywords
drop policy if exists "members read market keywords"
  on public.market_keywords;

create policy "members read market keywords"
  on public.market_keywords
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert market keywords"
  on public.market_keywords;

create policy "staff insert market keywords"
  on public.market_keywords
  for insert to authenticated
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete market keywords"
  on public.market_keywords;

create policy "staff delete market keywords"
  on public.market_keywords
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- Reports
drop policy if exists "members read research reports"
  on public.market_research_reports;

create policy "members read research reports"
  on public.market_research_reports
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert research reports"
  on public.market_research_reports;

create policy "staff insert research reports"
  on public.market_research_reports
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
  );

drop policy if exists "staff update research reports"
  on public.market_research_reports;

create policy "staff update research reports"
  on public.market_research_reports
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete research reports"
  on public.market_research_reports;

create policy "staff delete research reports"
  on public.market_research_reports
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants: uploads and their lines are added and deleted, never edited.
-- The identity columns of a brief or a report never change.
-- ---------------------------------------------------------------------------
revoke all on public.market_research_profiles from anon, authenticated;

revoke all on public.market_research_uploads from anon, authenticated;

revoke all on public.market_competitor_listings from anon, authenticated;

revoke all on public.market_keywords from anon, authenticated;

revoke all on public.market_research_reports from anon, authenticated;

grant select, insert, delete
  on public.market_research_profiles to authenticated;

grant update (
  focus, target_marketplaces, price_min, price_max, known_competitors,
  notes, web_research, updated_by, updated_at
) on public.market_research_profiles to authenticated;

grant select, insert, delete on public.market_research_uploads to authenticated;

grant select, insert, delete
  on public.market_competitor_listings to authenticated;

grant select, insert, delete on public.market_keywords to authenticated;

grant select, insert, delete on public.market_research_reports to authenticated;

grant update (
  report, sources, web_research, inputs_hash, ai_model, created_by, updated_at
) on public.market_research_reports to authenticated;
$elevanx$);
-- ========== STEP 3 of 4 END ==========

-- ========== STEP 4 of 4 START (remove the temporary helper) ==========
drop schema if exists elevanx_setup cascade;
-- ========== STEP 4 of 4 END ==========
