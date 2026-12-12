-- ElevanX: Website Audit Agent upgrade, in 4 small steps
--
-- For the Supabase SQL Editor (and SQL tools that run one command at a
-- time). It applies
-- supabase/migrations/20261212500000_website_audit_v2.sql,
-- unchanged, through a temporary helper that step 4 deletes.
--
-- What it adds: progress and review columns on audit_jobs (stage,
-- progress, review_status), and three new tables: crawl_pages (every page
-- the crawler read), audit_findings (each problem with its evidence and
-- fix, which your team can edit or hide) and audit_scores (the six
-- category scores). Clients only see an audit after your team approves
-- it. Audits that were already finished stay visible to clients. It does
-- not delete any existing data.
--
-- Run the client portal update (2026-12-12-client-portal-4-steps.sql)
-- first if you haven't yet.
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

-- ===== STEP 3 of 4 START (the whole Website Audit update) =====
select elevanx_setup.run($elevanx$
-- Website Audit Agent v2: evidence-based audits with admin review
--
-- The Brand Health Audit now crawls a bounded set of pages (home, product,
-- category and policy pages, robots.txt respected), runs fixed rule
-- checks in code, asks Claude to explain only what was measured, and
-- scores six weighted categories in code. A finished audit waits for a
-- staff member to approve it before the brand's client logins can see it.
--
-- audit_jobs gets:
--   stage, progress: where a running audit is (crawling, checking,
--     analysing, scoring, saving) and a 0-100 progress number, so the
--     page can show progress and nobody has to keep the browser open.
--   review_status: pending (just finished), approved (clients can see
--     it) or rejected (never shown to clients). Audits that were already
--     finished before this update are marked approved once, so nothing
--     clients can see today disappears.
-- crawl_pages: one row per page the crawler visited, with its HTTP
--   status, page type, timing and what was extracted.
-- audit_findings: one row per finding, with its evidence, impact,
--   recommendation, where it came from (rule check or AI observation),
--   and its review status. Staff can edit or reject findings; clients
--   only see findings of approved audits that were not rejected.
-- audit_scores: the six category scores, their weights and how many
--   checks passed, failed or could not run.
--
-- Safe to run more than once. No line is longer than 80 characters, so it
-- also runs through the 4-step file in supabase/sql-editor/.

-- ---------------------------------------------------------------------------
-- audit_jobs: progress and review
-- ---------------------------------------------------------------------------
alter table public.audit_jobs
  add column if not exists stage text,
  add column if not exists progress smallint not null default 0,
  add column if not exists reviewed_by uuid
    references auth.users (id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_note text;

-- review_status is added on its own so audits finished before this update
-- can be approved exactly once (they were already visible to clients).
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'audit_jobs'
      and column_name = 'review_status'
  ) then
    alter table public.audit_jobs
      add column review_status text not null default 'pending';
    update public.audit_jobs
      set review_status = 'approved'
      where status = 'completed';
  end if;
end
$$;

alter table public.audit_jobs
  drop constraint if exists audit_jobs_stage_check,
  drop constraint if exists audit_jobs_progress_check,
  drop constraint if exists audit_jobs_review_status_check,
  drop constraint if exists audit_jobs_review_note_check,
  drop constraint if exists audit_jobs_approved_only_when_completed;

alter table public.audit_jobs
  add constraint audit_jobs_stage_check check (
    stage is null or stage in (
      'queued', 'crawling', 'checking', 'analysing', 'scoring', 'saving',
      'done', 'failed'
    )
  ),
  add constraint audit_jobs_progress_check
    check (progress between 0 and 100),
  add constraint audit_jobs_review_status_check
    check (review_status in ('pending', 'approved', 'rejected')),
  add constraint audit_jobs_review_note_check
    check (review_note is null or char_length(review_note) <= 1000),
  add constraint audit_jobs_approved_only_when_completed
    check (review_status <> 'approved' or status = 'completed');

-- Lets the new tables point at an audit of the same organization and
-- the same brand, so a finding can never be filed under another brand.
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'audit_jobs_id_org_brand_key'
  ) then
    alter table public.audit_jobs
      add constraint audit_jobs_id_org_brand_key
      unique (id, organization_id, brand_id);
  end if;
end
$$;

-- ---------------------------------------------------------------------------
-- crawl_pages: one row per page visited
-- ---------------------------------------------------------------------------
create table if not exists public.crawl_pages (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  audit_id uuid not null,
  url text not null check (char_length(url) between 8 and 2000),
  page_type text not null check (
    page_type in (
      'home', 'product', 'category', 'policy', 'contact', 'about', 'faq',
      'other'
    )
  ),
  http_status smallint,
  robots_allowed boolean not null default true,
  response_ms integer check (response_ms is null or response_ms >= 0),
  size_bytes integer check (size_bytes is null or size_bytes >= 0),
  extracted jsonb check (
    extracted is null or jsonb_typeof(extracted) = 'object'
  ),
  error text check (error is null or char_length(error) <= 500),
  fetched_at timestamptz not null default now(),
  foreign key (audit_id, organization_id, brand_id)
    references public.audit_jobs (id, organization_id, brand_id)
    on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists crawl_pages_audit_idx
  on public.crawl_pages (audit_id);

-- ---------------------------------------------------------------------------
-- audit_findings: one row per finding
-- ---------------------------------------------------------------------------
create table if not exists public.audit_findings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  audit_id uuid not null,
  -- The rule check behind the finding; null for an AI observation.
  check_id text check (check_id is null or char_length(check_id) <= 60),
  category text not null check (
    category in (
      'seo', 'product_listing', 'user_experience', 'conversion', 'trust',
      'technical'
    )
  ),
  severity text not null
    check (severity in ('critical', 'high', 'medium', 'low')),
  title text not null check (char_length(title) between 2 and 200),
  business_impact text check (
    business_impact is null or char_length(business_impact) <= 2000
  ),
  recommendation text check (
    recommendation is null or char_length(recommendation) <= 2000
  ),
  evidence text not null check (char_length(evidence) between 1 and 4000),
  page_url text check (page_url is null or char_length(page_url) <= 2000),
  -- rule: measured by code. ai: an AI observation whose quoted evidence
  -- was found on the page. ai_image: an AI observation about an image.
  source text not null check (source in ('rule', 'ai', 'ai_image')),
  -- The AI's own confidence (0-1), not a measured probability.
  confidence numeric(3, 2)
    check (confidence is null or confidence between 0 and 1),
  position smallint not null default 0,
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected')),
  edited boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (audit_id, organization_id, brand_id)
    references public.audit_jobs (id, organization_id, brand_id)
    on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists audit_findings_audit_idx
  on public.audit_findings (audit_id, position);

drop trigger if exists audit_findings_updated_at on public.audit_findings;

create trigger audit_findings_updated_at
  before update on public.audit_findings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- audit_scores: the six category scores
-- ---------------------------------------------------------------------------
create table if not exists public.audit_scores (
  audit_id uuid not null,
  organization_id uuid not null,
  brand_id uuid not null,
  category text not null check (
    category in (
      'seo', 'product_listing', 'user_experience', 'conversion', 'trust',
      'technical'
    )
  ),
  -- Share of the overall score, in percent (e.g. 20 for 20%).
  weight numeric(5, 2) not null check (weight between 0 and 100),
  -- Null when none of the category's checks could run.
  score smallint check (score is null or score between 0 and 100),
  checks_passed smallint not null default 0,
  checks_warning smallint not null default 0,
  checks_failed smallint not null default 0,
  checks_unavailable smallint not null default 0,
  methodology text
    check (methodology is null or char_length(methodology) <= 1000),
  created_at timestamptz not null default now(),
  primary key (audit_id, category),
  foreign key (audit_id, organization_id, brand_id)
    references public.audit_jobs (id, organization_id, brand_id)
    on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.crawl_pages enable row level security;
alter table public.audit_findings enable row level security;
alter table public.audit_scores enable row level security;

-- Agency staff: members read, writers change.
drop policy if exists "members read crawl pages" on public.crawl_pages;

create policy "members read crawl pages" on public.crawl_pages
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff write crawl pages" on public.crawl_pages;

create policy "staff write crawl pages" on public.crawl_pages
  for all to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "members read audit findings"
  on public.audit_findings;

create policy "members read audit findings" on public.audit_findings
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff write audit findings"
  on public.audit_findings;

create policy "staff write audit findings" on public.audit_findings
  for all to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "members read audit scores" on public.audit_scores;

create policy "members read audit scores" on public.audit_scores
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff write audit scores" on public.audit_scores;

create policy "staff write audit scores" on public.audit_scores
  for all to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

-- Brand clients: only approved audits, and never rejected findings.
-- Crawl pages stay agency-only.
drop policy if exists "brand clients read finished audits"
  on public.audit_jobs;

create policy "brand clients read finished audits" on public.audit_jobs
  for select to authenticated
  using (
    public.is_brand_client(brand_id)
    and status = 'completed'
    and review_status = 'approved'
  );

drop policy if exists "brand clients read audit findings"
  on public.audit_findings;

create policy "brand clients read audit findings" on public.audit_findings
  for select to authenticated
  using (
    public.is_brand_client(brand_id)
    and review_status <> 'rejected'
    and exists (
      select 1 from public.audit_jobs j
      where j.id = audit_findings.audit_id
        and j.status = 'completed'
        and j.review_status = 'approved'
    )
  );

drop policy if exists "brand clients read audit scores"
  on public.audit_scores;

create policy "brand clients read audit scores" on public.audit_scores
  for select to authenticated
  using (
    public.is_brand_client(brand_id)
    and exists (
      select 1 from public.audit_jobs j
      where j.id = audit_scores.audit_id
        and j.status = 'completed'
        and j.review_status = 'approved'
    )
  );

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on public.crawl_pages, public.audit_findings, public.audit_scores
  from anon, authenticated;

grant select, insert, update, delete
  on public.crawl_pages, public.audit_findings, public.audit_scores
  to authenticated;
$elevanx$);
-- ========== STEP 3 of 4 END ==========

-- ========== STEP 4 of 4 START (remove the temporary helper) ==========
drop schema if exists elevanx_setup cascade;
-- ========== STEP 4 of 4 END ==========
