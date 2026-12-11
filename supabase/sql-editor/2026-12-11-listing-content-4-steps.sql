-- ElevanX: Listing & Content database update in 4 small steps
--
-- For SQL tools that run one command at a time and reject CREATE POLICY
-- (errors like "Expected: an object type after CREATE").
-- It applies supabase/migrations/20261211200000_listing_content.sql,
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

-- ===================== STEP 3 of 4 START (Run the whole Listing & Content update in one go) =====================
select elevanx_setup.run($elevanx$
-- Listing & Content agent
-- One row per analysed SKU (a Product Intelligence item) once Claude has
-- drafted its marketplace content: Amazon and Flipkart titles, five bullet
-- points, a description, backend keywords and an A+ content brief.
-- Nothing here is sent to a marketplace. A person edits and approves each
-- draft; only approved rows are exported.
--
-- Written without triggers, DO blocks or new types so every statement can be
-- run on its own in the Supabase SQL editor (see supabase/sql-editor/).
-- Same tenant model as the other tables: organization_id on every row, RLS,
-- and composite foreign keys so a row can't point at another tenant's data.

-- Lets listing rows reference an item together with its organization.
alter table public.product_intelligence_items
  add constraint product_intelligence_items_id_org_key unique (id, organization_id);

create table public.listing_content (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  run_id uuid not null,
  item_id uuid not null unique,
  sku text not null check (char_length(sku) <= 64),
  name text not null check (char_length(name) <= 500),
  -- draft: written by AI or edited, waiting for review. approved: checked by a person.
  status text not null default 'draft' check (status in ('draft', 'approved')),
  -- The current content, as edited by the team.
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  -- Claude's original draft, kept so edits can be compared or undone.
  ai_content jsonb not null check (jsonb_typeof(ai_content) = 'object'),
  -- Hash of the product facts Claude saw. Same facts for the same brand reuse the content.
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

create index listing_content_run_idx on public.listing_content (run_id, status);

create index listing_content_reuse_idx on public.listing_content (brand_id, facts_hash, updated_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.listing_content enable row level security;

create policy "members read listing content" on public.listing_content
  for select to authenticated using (public.is_org_member(organization_id));

create policy "staff insert listing content" on public.listing_content
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
    and status = 'draft'
  );

create policy "staff update listing content" on public.listing_content
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

create policy "staff delete listing content" on public.listing_content
  for delete to authenticated using (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants: the identity columns (organization, brand, run, item, SKU) never change.
-- ---------------------------------------------------------------------------
revoke all on public.listing_content from anon, authenticated;

grant select, insert, delete on public.listing_content to authenticated;

grant update (status, content, ai_content, facts_hash, ai_model, reused, edited, updated_by, approved_by, approved_at, updated_at)
  on public.listing_content to authenticated;
$elevanx$);
-- ===================== STEP 3 of 4 END =====================

-- ===================== STEP 4 of 4 START (Remove the temporary helper again) =====================
drop schema elevanx_setup cascade;
-- ===================== STEP 4 of 4 END =====================
