-- ElevanX: Sales agent database update in 4 small steps
--
-- For the Supabase SQL Editor (and SQL tools that run one command at a
-- time). It applies
-- supabase/migrations/20261212100000_sales_agent.sql,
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

-- ======== STEP 3 of 4 START (the whole Sales agent update) ========
select elevanx_setup.run($elevanx$
-- ElevanX Sales agent
-- A small built-in sales pipeline for finding brands that don't sell
-- online yet and winning them as clients. Prospects are typed in,
-- imported from a CSV or Excel file, or suggested by Claude's web
-- research (marked as an estimate). For each prospect the agent checks
-- the website and online presence, writes a personalised audit with the
-- Brand Health Audit engine, and drafts a cold email with follow-ups.
-- Nothing is sent automatically: the team copies each email, sends it
-- from their own mailbox and marks it as sent here.
--
-- sales_prospects: one row per prospect brand, with its stage, next
--   follow-up date, online presence check and personalised audit.
-- sales_emails: the cold email and follow-ups for a prospect (drafts,
--   sent or skipped), each with the date it is due.
-- sales_activities: the prospect's history (notes, calls, stage changes,
--   emails sent). Rows are never changed once written.
--
-- Safe to run more than once: tables and indexes use IF NOT EXISTS and
-- every policy is dropped before it is created again. No triggers, DO
-- blocks or new types, so it also runs through the 4-step file in
-- supabase/sql-editor/. No line is longer than 80 characters.
-- Same tenant model as the other tables: organization_id on every row,
-- RLS, and composite foreign keys so a row can't point at another
-- tenant's data.

create table if not exists public.sales_prospects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  company_name text not null
    check (char_length(btrim(company_name)) between 2 and 120),
  website_url text
    check (
      website_url is null
      or (char_length(website_url) <= 300 and website_url ~* '^https?://')
    ),
  category text check (category is null or char_length(category) <= 80),
  city text check (city is null or char_length(city) <= 80),
  contact_name text
    check (contact_name is null or char_length(contact_name) <= 120),
  contact_role text
    check (contact_role is null or char_length(contact_role) <= 120),
  contact_email text
    check (contact_email is null or char_length(contact_email) <= 254),
  contact_phone text
    check (contact_phone is null or char_length(contact_phone) <= 30),
  -- Where the prospect came from. ai_research rows are Claude's estimate.
  source text not null default 'manual'
    check (source in ('manual', 'import', 'ai_research')),
  -- Why Claude suggested it, with its web sources (for ai_research).
  source_note text
    check (source_note is null or char_length(source_note) <= 2000),
  source_urls jsonb not null default '[]'::jsonb
    check (jsonb_typeof(source_urls) = 'array'),
  stage text not null default 'new'
    check (
      stage in (
        'new', 'researched', 'contacted', 'replied', 'meeting',
        'proposal', 'won', 'lost'
      )
    ),
  next_follow_up_on date,
  last_contacted_on date,
  notes text check (notes is null or char_length(notes) <= 4000),
  -- Online presence measured from the website (store, marketplaces...).
  presence jsonb
    check (presence is null or jsonb_typeof(presence) = 'object'),
  -- Personalised audit: same report shape as a Brand Health Audit.
  audit_status text not null default 'none'
    check (audit_status in ('none', 'running', 'completed', 'failed')),
  audit jsonb check (audit is null or jsonb_typeof(audit) = 'object'),
  audit_score smallint
    check (audit_score is null or audit_score between 0 and 100),
  audit_model text
    check (audit_model is null or char_length(audit_model) <= 80),
  audit_error text
    check (audit_error is null or char_length(audit_error) <= 500),
  audit_started_at timestamptz,
  audit_completed_at timestamptz,
  -- The brand created from this prospect once it was won.
  brand_id uuid,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_prospects_id_org_key unique (id, organization_id)
);

create unique index if not exists sales_prospects_org_name_key
  on public.sales_prospects (organization_id, lower(btrim(company_name)));

create index if not exists sales_prospects_org_stage_idx
  on public.sales_prospects (organization_id, stage);

create index if not exists sales_prospects_follow_up_idx
  on public.sales_prospects (organization_id, next_follow_up_on);

create table if not exists public.sales_emails (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  prospect_id uuid not null,
  -- 1 is the first (cold) email, 2 and up are the follow-ups.
  step smallint not null check (step between 1 and 6),
  subject text not null
    check (char_length(btrim(subject)) between 1 and 200),
  body text not null check (char_length(btrim(body)) between 1 and 6000),
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'skipped')),
  -- Days to wait after the email before, for a follow-up.
  wait_days smallint not null default 0
    check (wait_days between 0 and 60),
  due_on date,
  sent_on date,
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint sales_emails_prospect_step_key unique (prospect_id, step),
  foreign key (prospect_id, organization_id)
    references public.sales_prospects (id, organization_id)
    on delete cascade
);

create table if not exists public.sales_activities (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  prospect_id uuid not null,
  kind text not null
    check (
      kind in (
        'note', 'call', 'meeting', 'email', 'stage', 'follow_up',
        'audit', 'created'
      )
    ),
  summary text not null
    check (char_length(btrim(summary)) between 1 and 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (prospect_id, organization_id)
    references public.sales_prospects (id, organization_id)
    on delete cascade
);

create index if not exists sales_activities_prospect_idx
  on public.sales_activities (prospect_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.sales_prospects enable row level security;

alter table public.sales_emails enable row level security;

alter table public.sales_activities enable row level security;

-- Prospects
drop policy if exists "members read sales prospects"
  on public.sales_prospects;

create policy "members read sales prospects"
  on public.sales_prospects
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert sales prospects"
  on public.sales_prospects;

create policy "staff insert sales prospects"
  on public.sales_prospects
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
  );

drop policy if exists "staff update sales prospects"
  on public.sales_prospects;

create policy "staff update sales prospects"
  on public.sales_prospects
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete sales prospects"
  on public.sales_prospects;

create policy "staff delete sales prospects"
  on public.sales_prospects
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- Emails
drop policy if exists "members read sales emails"
  on public.sales_emails;

create policy "members read sales emails"
  on public.sales_emails
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert sales emails"
  on public.sales_emails;

create policy "staff insert sales emails"
  on public.sales_emails
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
  );

drop policy if exists "staff update sales emails"
  on public.sales_emails;

create policy "staff update sales emails"
  on public.sales_emails
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete sales emails"
  on public.sales_emails;

create policy "staff delete sales emails"
  on public.sales_emails
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- Activities (history: added, never changed)
drop policy if exists "members read sales activities"
  on public.sales_activities;

create policy "members read sales activities"
  on public.sales_activities
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert sales activities"
  on public.sales_activities;

create policy "staff insert sales activities"
  on public.sales_activities
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
  );

-- ---------------------------------------------------------------------------
-- Grants. The tenant and the creator of a row never change.
-- ---------------------------------------------------------------------------
revoke all on public.sales_prospects from anon, authenticated;

revoke all on public.sales_emails from anon, authenticated;

revoke all on public.sales_activities from anon, authenticated;

grant select, insert, delete on public.sales_prospects to authenticated;

grant update (
  company_name, website_url, category, city, contact_name, contact_role,
  contact_email, contact_phone, stage, next_follow_up_on,
  last_contacted_on, notes, presence, audit_status, audit, audit_score,
  audit_model, audit_error, audit_started_at, audit_completed_at,
  brand_id, updated_at
) on public.sales_prospects to authenticated;

grant select, insert, delete on public.sales_emails to authenticated;

grant update (
  subject, body, status, wait_days, due_on, sent_on, ai_model,
  updated_at
) on public.sales_emails to authenticated;

grant select, insert on public.sales_activities to authenticated;
$elevanx$);
-- ========== STEP 3 of 4 END ==========

-- ========== STEP 4 of 4 START (remove the temporary helper) ==========
drop schema if exists elevanx_setup cascade;
-- ========== STEP 4 of 4 END ==========
