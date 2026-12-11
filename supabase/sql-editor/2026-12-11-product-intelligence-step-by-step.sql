-- ElevanX: Product Intelligence database update, ONE COMMAND AT A TIME
--
-- Use this only if your SQL tool says "Only singular query allowed" or
-- "Expected: an SQL statement". It is the same as
-- supabase/migrations/20261211100000_product_intelligence.sql, split into
-- 26 single commands.
--
-- For each step below, in order:
--   1. Copy only the lines between "STEP x START" and "STEP x END".
--   2. Paste them into an empty query box and press Run.
--   3. Wait for "Success", clear the box, and go to the next step.
-- If a step says "already exists", it was done before: skip to the next one.

-- ===================== STEP 1 of 26 START =====================
create type public.pi_run_status as enum ('analysed', 'ai_running', 'completed', 'failed');
-- ===================== STEP 1 of 26 END =======================

-- ===================== STEP 2 of 26 START =====================
create table public.product_intelligence_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  file_name text not null check (char_length(file_name) between 1 and 255),
  sku_count integer not null check (sku_count between 1 and 1000),
  status public.pi_run_status not null default 'analysed',
  summary jsonb not null default '{}'::jsonb,
  insights jsonb,
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  ai_error text check (ai_error is null or char_length(ai_error) <= 500),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (id, organization_id),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
-- ===================== STEP 2 of 26 END =======================

-- ===================== STEP 3 of 26 START =====================
create index product_intelligence_runs_org_idx
  on public.product_intelligence_runs (organization_id, created_at desc);
-- ===================== STEP 3 of 26 END =======================

-- ===================== STEP 4 of 26 START =====================
create index product_intelligence_runs_brand_idx
  on public.product_intelligence_runs (brand_id, created_at desc);
-- ===================== STEP 4 of 26 END =======================

-- ===================== STEP 5 of 26 START =====================
create trigger product_intelligence_runs_updated_at before update on public.product_intelligence_runs
  for each row execute function public.set_updated_at();
-- ===================== STEP 5 of 26 END =======================

-- ===================== STEP 6 of 26 START =====================
create table public.product_intelligence_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  run_id uuid not null,
  brand_id uuid not null,
  line integer not null check (line >= 2),
  sku text not null check (char_length(sku) <= 64),
  name text not null check (char_length(name) <= 500),
  attributes jsonb not null default '{}'::jsonb,
  completeness smallint not null check (completeness between 0 and 100),
  readiness smallint not null check (readiness between 0 and 100),
  missing text[] not null default '{}',
  issues jsonb not null default '[]'::jsonb,
  content_hash text not null check (char_length(content_hash) = 64),
  ai jsonb,
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  created_at timestamptz not null default now(),
  foreign key (run_id, organization_id)
    references public.product_intelligence_runs (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
-- ===================== STEP 6 of 26 END =======================

-- ===================== STEP 7 of 26 START =====================
create index product_intelligence_items_run_idx on public.product_intelligence_items (run_id, line);
-- ===================== STEP 7 of 26 END =======================

-- ===================== STEP 8 of 26 START =====================
create index product_intelligence_items_pending_idx on public.product_intelligence_items (run_id) where ai is null;
-- ===================== STEP 8 of 26 END =======================

-- ===================== STEP 9 of 26 START =====================
create index product_intelligence_items_reuse_idx
  on public.product_intelligence_items (brand_id, content_hash) where ai is not null;
-- ===================== STEP 9 of 26 END =======================

-- ===================== STEP 10 of 26 START =====================
create or replace function public.pi_item_matches_run()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.product_intelligence_runs r
    where r.id = new.run_id and r.brand_id = new.brand_id and r.organization_id = new.organization_id
  ) then
    raise exception 'Item brand does not match its run' using errcode = '23503';
  end if;
  return new;
end;
$$;
-- ===================== STEP 10 of 26 END =======================

-- ===================== STEP 11 of 26 START =====================
create trigger product_intelligence_items_match_run before insert on public.product_intelligence_items
  for each row execute function public.pi_item_matches_run();
-- ===================== STEP 11 of 26 END =======================

-- ===================== STEP 12 of 26 START =====================
alter table public.product_intelligence_runs enable row level security;
-- ===================== STEP 12 of 26 END =======================

-- ===================== STEP 13 of 26 START =====================
alter table public.product_intelligence_items enable row level security;
-- ===================== STEP 13 of 26 END =======================

-- ===================== STEP 14 of 26 START =====================
create policy "members read product intelligence runs" on public.product_intelligence_runs
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 14 of 26 END =======================

-- ===================== STEP 15 of 26 START =====================
create policy "staff insert product intelligence runs" on public.product_intelligence_runs
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
    and status = 'analysed'
  );
-- ===================== STEP 15 of 26 END =======================

-- ===================== STEP 16 of 26 START =====================
create policy "staff update product intelligence runs" on public.product_intelligence_runs
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
-- ===================== STEP 16 of 26 END =======================

-- ===================== STEP 17 of 26 START =====================
create policy "owners and admins delete product intelligence runs" on public.product_intelligence_runs
  for delete to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]));
-- ===================== STEP 17 of 26 END =======================

-- ===================== STEP 18 of 26 START =====================
create policy "members read product intelligence items" on public.product_intelligence_items
  for select to authenticated using (public.is_org_member(organization_id));
-- ===================== STEP 18 of 26 END =======================

-- ===================== STEP 19 of 26 START =====================
create policy "staff insert product intelligence items" on public.product_intelligence_items
  for insert to authenticated
  with check (public.can_write_org(organization_id) and ai is null);
-- ===================== STEP 19 of 26 END =======================

-- ===================== STEP 20 of 26 START =====================
create policy "staff update product intelligence items" on public.product_intelligence_items
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
-- ===================== STEP 20 of 26 END =======================

-- ===================== STEP 21 of 26 START =====================
revoke all on public.product_intelligence_runs, public.product_intelligence_items from anon, authenticated;
-- ===================== STEP 21 of 26 END =======================

-- ===================== STEP 22 of 26 START =====================
grant select, insert, delete on public.product_intelligence_runs to authenticated;
-- ===================== STEP 22 of 26 END =======================

-- ===================== STEP 23 of 26 START =====================
grant update (status, insights, ai_model, ai_error, completed_at) on public.product_intelligence_runs to authenticated;
-- ===================== STEP 23 of 26 END =======================

-- ===================== STEP 24 of 26 START =====================
grant select, insert on public.product_intelligence_items to authenticated;
-- ===================== STEP 24 of 26 END =======================

-- ===================== STEP 25 of 26 START =====================
grant update (ai, ai_model) on public.product_intelligence_items to authenticated;
-- ===================== STEP 25 of 26 END =======================

-- ===================== STEP 26 of 26 START =====================
revoke all on function public.pi_item_matches_run() from anon, public;
-- ===================== STEP 26 of 26 END =======================

