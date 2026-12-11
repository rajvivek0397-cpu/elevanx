-- ElevanX database update for 11 December 2026, as ONE statement.
--
-- Use this if the Supabase SQL Editor says "Only singular query allowed".
-- If it instead says "Expected: an SQL statement, found: do", your SQL tool
-- does not accept DO blocks: use 2026-12-11-product-intelligence-step-by-step.sql.
-- It applies these two migrations, skipping any that is already applied:
--   20261211000000_brand_health_audit_results.sql
--   20261211100000_product_intelligence.sql
-- Generated from those files; keep it in step if they change.
--
-- How: Supabase > SQL Editor > New query, paste ALL of this, press Run.
-- Safe to run more than once.

do $update$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'audit_jobs' and column_name = 'audit_type'
  ) then
    execute $m1$
-- Brand Health Audit results
-- The audit engine (server-side, run as the signed-in staff member) writes
-- its structured report onto the audit job. RLS is unchanged: only members of
-- the job's organization can read it, and only staff can update it.

alter table public.audit_jobs
  -- basic: website only (lead generation). advanced: website + catalogue.
  add column audit_type text not null default 'basic' check (audit_type in ('basic', 'advanced')),
  add column overall_score smallint check (overall_score is null or overall_score between 0 and 100),
  add column report jsonb check (report is null or jsonb_typeof(report) = 'object'),
  add column model text check (model is null or char_length(model) <= 80),
  add column pages_analyzed smallint check (pages_analyzed is null or pages_analyzed between 0 and 100);

-- Only a completed job carries a report or score.
alter table public.audit_jobs
  add constraint audit_jobs_report_only_when_completed
  check (status = 'completed' or (report is null and overall_score is null));

$m1$;
    raise notice 'Applied: brand health audit results';
  else
    raise notice 'Already applied: brand health audit results';
  end if;

  if to_regclass('public.product_intelligence_runs') is null then
    execute $m2$
-- Product Intelligence agent
-- A "run" is one analysed SKU sheet for one brand. Each row of the sheet
-- becomes an item with the rule-based checks (plain code) and, once the AI
-- step has run, Claude's categorisation and opportunity notes.
-- Same tenant model as the foundation: organization_id on every row, RLS on
-- every table, and composite foreign keys so a row can't point at another
-- tenant's brand or run.

create type public.pi_run_status as enum ('analysed', 'ai_running', 'completed', 'failed');

create table public.product_intelligence_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  file_name text not null check (char_length(file_name) between 1 and 255),
  sku_count integer not null check (sku_count between 1 and 1000),
  status public.pi_run_status not null default 'analysed',
  -- Catalogue-level numbers computed by plain code (coverage, issue counts, prices).
  summary jsonb not null default '{}'::jsonb,
  -- Claude's catalogue-level opportunities, written by the AI step.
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
create index product_intelligence_runs_org_idx
  on public.product_intelligence_runs (organization_id, created_at desc);
create index product_intelligence_runs_brand_idx
  on public.product_intelligence_runs (brand_id, created_at desc);

create trigger product_intelligence_runs_updated_at before update on public.product_intelligence_runs
  for each row execute function public.set_updated_at();

create table public.product_intelligence_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  run_id uuid not null,
  brand_id uuid not null,
  -- 1-based line in the sheet, counting the header as line 1.
  line integer not null check (line >= 2),
  sku text not null check (char_length(sku) <= 64),
  name text not null check (char_length(name) <= 500),
  -- Details pulled from the sheet, normalised to ElevanX attribute names.
  attributes jsonb not null default '{}'::jsonb,
  completeness smallint not null check (completeness between 0 and 100),
  readiness smallint not null check (readiness between 0 and 100),
  missing text[] not null default '{}',
  issues jsonb not null default '[]'::jsonb,
  -- Hash of what the AI step would see, so unchanged products reuse earlier results.
  content_hash text not null check (char_length(content_hash) = 64),
  ai jsonb,
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  created_at timestamptz not null default now(),
  foreign key (run_id, organization_id)
    references public.product_intelligence_runs (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
create index product_intelligence_items_run_idx on public.product_intelligence_items (run_id, line);
create index product_intelligence_items_pending_idx on public.product_intelligence_items (run_id) where ai is null;
create index product_intelligence_items_reuse_idx
  on public.product_intelligence_items (brand_id, content_hash) where ai is not null;

-- Items must belong to the same brand as their run.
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

create trigger product_intelligence_items_match_run before insert on public.product_intelligence_items
  for each row execute function public.pi_item_matches_run();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.product_intelligence_runs enable row level security;
alter table public.product_intelligence_items enable row level security;

create policy "members read product intelligence runs" on public.product_intelligence_runs
  for select to authenticated using (public.is_org_member(organization_id));
create policy "staff insert product intelligence runs" on public.product_intelligence_runs
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
    and status = 'analysed'
  );
create policy "staff update product intelligence runs" on public.product_intelligence_runs
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
create policy "owners and admins delete product intelligence runs" on public.product_intelligence_runs
  for delete to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]));

create policy "members read product intelligence items" on public.product_intelligence_items
  for select to authenticated using (public.is_org_member(organization_id));
create policy "staff insert product intelligence items" on public.product_intelligence_items
  for insert to authenticated
  with check (public.can_write_org(organization_id) and ai is null);
create policy "staff update product intelligence items" on public.product_intelligence_items
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants: column-level updates so only the AI step's fields can change.
-- ---------------------------------------------------------------------------
revoke all on public.product_intelligence_runs, public.product_intelligence_items from anon, authenticated;

grant select, insert, delete on public.product_intelligence_runs to authenticated;
grant update (status, insights, ai_model, ai_error, completed_at) on public.product_intelligence_runs to authenticated;
grant select, insert on public.product_intelligence_items to authenticated;
grant update (ai, ai_model) on public.product_intelligence_items to authenticated;

revoke all on function public.pi_item_matches_run() from anon, public;

$m2$;
    raise notice 'Applied: product intelligence';
  else
    raise notice 'Already applied: product intelligence';
  end if;
end
$update$;
