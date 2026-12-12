-- ElevanX: Creative Intelligence database update in 4 small steps
--
-- For the Supabase SQL Editor (and SQL tools that run one command at a
-- time). It applies
-- supabase/migrations/20261212000000_creative_intelligence.sql,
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

-- ===== STEP 3 of 4 START (the whole Creative Intelligence update) =====
select elevanx_setup.run($elevanx$
-- Creative Intelligence agent
-- Reviews a brand's product images against the Amazon.in and Flipkart
-- image rules, finds the angles each product is missing and writes a
-- creative brief (a shot list) for the designer or photographer.
-- Images are uploaded by the team, or downloaded from the image links in
-- the brand's SKU sheet. No marketplace account is connected.
--
-- creative_images: one row per product image. The original file is not
--   kept: only what was measured from it (size, pixels, background, how
--   much of the frame the product fills), a small preview, a reduced copy
--   for Claude to look at again, and Claude's review.
-- creative_briefs: Claude's creative brief per brand and SKU.
--
-- Safe to run more than once: tables and indexes use IF NOT EXISTS and
-- every policy is dropped before it is created again. No triggers, DO
-- blocks or new types, so it also runs through the 4-step file in
-- supabase/sql-editor/. No line is longer than 80 characters.
-- Same tenant model as the other tables: organization_id on every row,
-- RLS, and composite foreign keys so a row can't point at another
-- tenant's data.

create table if not exists public.creative_images (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  sku text not null check (char_length(btrim(sku)) between 1 and 64),
  -- Order on the listing: 1 is the main image.
  position smallint not null check (position between 1 and 50),
  file_name text not null
    check (char_length(btrim(file_name)) between 1 and 200),
  source text not null default 'upload'
    check (source in ('upload', 'link')),
  source_url text
    check (
      source_url is null
      or (char_length(source_url) <= 1000 and source_url ~* '^https?://')
    ),
  format text not null check (char_length(format) between 2 and 10),
  width integer not null check (width between 1 and 100000),
  height integer not null check (height between 1 and 100000),
  file_bytes integer not null check (file_bytes between 1 and 50000000),
  -- SHA-256 of the original file, so the same image isn't added twice.
  sha256 text not null check (char_length(sha256) = 64),
  -- Small preview for the page (a data: URL).
  thumbnail text not null
    check (
      char_length(thumbnail) <= 200000
      and thumbnail like 'data:image/%'
    ),
  -- Reduced JPEG copy (base64), so Claude can review the image again.
  review_copy text check (char_length(review_copy) <= 3000000),
  -- What code measured: background, fill, transparency...
  measured jsonb not null default '{}'::jsonb
    check (jsonb_typeof(measured) = 'object'),
  -- The kind of shot (front, back, lifestyle...), from Claude or the team.
  shot_type text check (
    shot_type is null
    or shot_type in (
      'front', 'back', 'side', 'angled', 'top', 'bottom', 'detail',
      'scale', 'lifestyle', 'on_model', 'infographic', 'dimensions',
      'in_the_box', 'packaging', 'variants', 'other'
    )
  ),
  shot_type_by text
    check (shot_type_by is null or shot_type_by in ('ai', 'team')),
  -- Claude's review of the image.
  vision jsonb check (vision is null or jsonb_typeof(vision) = 'object'),
  vision_model text
    check (vision_model is null or char_length(vision_model) <= 80),
  vision_error text
    check (vision_error is null or char_length(vision_error) <= 300),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists creative_images_brand_idx
  on public.creative_images (brand_id, sku, position);

create unique index if not exists creative_images_same_file_key
  on public.creative_images (brand_id, sku, sha256);

create table if not exists public.creative_briefs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  sku text not null check (char_length(btrim(sku)) between 1 and 64),
  brief jsonb not null check (jsonb_typeof(brief) = 'object'),
  -- Hash of what Claude saw, so the page can tell when it changed.
  inputs_hash text not null check (char_length(inputs_hash) = 64),
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint creative_briefs_brand_sku_key unique (brand_id, sku),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.creative_images enable row level security;

alter table public.creative_briefs enable row level security;

-- Images
drop policy if exists "members read creative images"
  on public.creative_images;

create policy "members read creative images"
  on public.creative_images
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert creative images"
  on public.creative_images;

create policy "staff insert creative images"
  on public.creative_images
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
  );

drop policy if exists "staff update creative images"
  on public.creative_images;

create policy "staff update creative images"
  on public.creative_images
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete creative images"
  on public.creative_images;

create policy "staff delete creative images"
  on public.creative_images
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- Briefs
drop policy if exists "members read creative briefs"
  on public.creative_briefs;

create policy "members read creative briefs"
  on public.creative_briefs
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert creative briefs"
  on public.creative_briefs;

create policy "staff insert creative briefs"
  on public.creative_briefs
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
  );

drop policy if exists "staff update creative briefs"
  on public.creative_briefs;

create policy "staff update creative briefs"
  on public.creative_briefs
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete creative briefs"
  on public.creative_briefs;

create policy "staff delete creative briefs"
  on public.creative_briefs
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants: what was measured from a file never changes. Only the order,
-- the shot type and Claude's review can be updated.
-- ---------------------------------------------------------------------------
revoke all on public.creative_images from anon, authenticated;

revoke all on public.creative_briefs from anon, authenticated;

grant select, insert, delete on public.creative_images to authenticated;

grant update (
  position, shot_type, shot_type_by, vision, vision_model, vision_error,
  updated_at
) on public.creative_images to authenticated;

grant select, insert, delete on public.creative_briefs to authenticated;

grant update (
  brief, inputs_hash, ai_model, created_by, updated_at
) on public.creative_briefs to authenticated;
$elevanx$);
-- ========== STEP 3 of 4 END ==========

-- ========== STEP 4 of 4 START (remove the temporary helper) ==========
drop schema if exists elevanx_setup cascade;
-- ========== STEP 4 of 4 END ==========
