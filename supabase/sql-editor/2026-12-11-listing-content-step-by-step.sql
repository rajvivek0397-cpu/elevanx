-- ElevanX: Listing & Content database update, ONE COMMAND AT A TIME
--
-- Use this only if your SQL tool says "Only singular query allowed" or
-- "Expected: an SQL statement". It is the same as
-- supabase/migrations/20261211200000_listing_content.sql, split into
-- 12 single commands. Needs the Product Intelligence update first.
--
-- For each step below, in order:
--   1. Copy only the lines between "STEP x START" and "STEP x END".
--   2. Paste them into an empty query box and press Run.
--   3. Wait for "Success", clear the box, and go to the next step.
-- If a step says "already exists", it was done before: skip to the next one.

-- ===================== STEP 1 of 12 START =====================
alter table public.product_intelligence_items
  add constraint product_intelligence_items_id_org_key unique (id, organization_id);
-- ===================== STEP 1 of 12 END =======================

-- ===================== STEP 2 of 12 START =====================
create table public.listing_content (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  run_id uuid not null,
  item_id uuid not null unique,
  sku text not null check (char_length(sku) <= 64),
  name text not null check (char_length(name) <= 500),
  status text not null default 'draft' check (status in ('draft', 'approved')),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  ai_content jsonb not null check (jsonb_typeof(ai_content) = 'object'),
  facts_hash text not null check (char_length(facts_hash) = 64),
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  reused boolean not null default false,
  edited boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  updated_by uuid references auth.users (id) on delete set null,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint listing_content_approval check (status = 'draft' or approved_at is not null),
  foreign key (item_id, organization_id)
    references public.product_intelligence_items (id, organization_id) on delete cascade,
  foreign key (run_id, organization_id)
    references public.product_intelligence_runs (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
-- ===================== STEP 2 of 12 END =======================

-- ===================== STEP 3 of 12 START =====================
create index listing_content_run_idx on public.listing_content (run_id, status);
-- ===================== STEP 3 of 12 END =======================

-- ===================== STEP 4 of 12 START =====================
create index listing_content_reuse_idx on public.listing_content (brand_id, facts_hash, updated_at desc);
-- ===================== STEP 4 of 12 END =======================

-- ===================== STEP 5 of 12 START =====================
alter table public.listing_content enable row level security;
-- ===================== STEP 5 of 12 END =======================

-- ===================== STEP 6 of 12 START =====================
create policy "members read listing content" on public.listing_content
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 6 of 12 END =======================

-- ===================== STEP 7 of 12 START =====================
create policy "staff insert listing content" on public.listing_content
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
    and status = 'draft'
  );
-- ===================== STEP 7 of 12 END =======================

-- ===================== STEP 8 of 12 START =====================
create policy "staff update listing content" on public.listing_content
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
-- ===================== STEP 8 of 12 END =======================

-- ===================== STEP 9 of 12 START =====================
create policy "staff delete listing content" on public.listing_content
  for delete to authenticated using (public.can_write_org(organization_id));
-- ===================== STEP 9 of 12 END =======================

-- ===================== STEP 10 of 12 START =====================
revoke all on public.listing_content from anon, authenticated;
-- ===================== STEP 10 of 12 END =======================

-- ===================== STEP 11 of 12 START =====================
grant select, insert, delete on public.listing_content to authenticated;
-- ===================== STEP 11 of 12 END =======================

-- ===================== STEP 12 of 12 START =====================
grant update (status, content, ai_content, facts_hash, ai_model, reused, edited, updated_by, approved_by, approved_at, updated_at)
  on public.listing_content to authenticated;
-- ===================== STEP 12 of 12 END =======================
