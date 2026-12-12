-- ElevanX: Client portal + admin command centre, in 4 small steps
--
-- For the Supabase SQL Editor (and SQL tools that run one command at a
-- time). It applies
-- supabase/migrations/20261212300000_client_portal.sql,
-- unchanged, through a temporary helper that step 4 deletes.
--
-- What it adds: client logins per brand (each brand only sees its own
-- data), document uploads, client requests, approvals, subscriptions and
-- AI cost tracking. It also creates the private "client-files" storage
-- bucket. It does not change or delete any existing data.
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

-- ====== STEP 3 of 4 START (the whole Client portal update) ======
select elevanx_setup.run($elevanx$
-- Client portal and admin command centre
--
-- Phase 1: each brand gets its own client logins, kept apart by RLS on
-- brand_id. A client user is NOT a member of the agency organization, so
-- none of the existing "members read ..." policies apply to them. They
-- only see rows whose brand_id is one of their brands, through the extra
-- "brand clients read ..." policies below.
--   brand_members: which user can see which brand, and as what
--     (client_admin can upload, ask and approve; client_viewer only reads).
--   brand_invites: emails the agency invited. When that person signs up
--     and confirms their email, accept_brand_invites() turns the invite
--     into a brand_members row.
--   uploaded_files: documents uploaded by the agency or the client. The
--     file itself sits in the private "client-files" storage bucket under
--     <brand_id>/...
--   client_requests: requests a client sends to the agency.
--   approvals: deliverables the agency sends to a client for sign-off,
--     and the client's decision (approved or changes requested).
--
-- Phase 2 (agency side only; clients see their own plan):
--   subscriptions: plan, services and monthly fee per brand.
--   usage_logs: one row per Claude API call, with tokens and estimated
--     cost in US dollars, so AI spend can be tracked per client.
--
-- Safe to run more than once: IF NOT EXISTS, CREATE OR REPLACE, and every
-- policy is dropped before it is created again. No line is longer than 80
-- characters, so it also runs through the 4-step file in
-- supabase/sql-editor/.

-- ---------------------------------------------------------------------------
-- Client logins
-- ---------------------------------------------------------------------------
create table if not exists public.brand_members (
  brand_id uuid not null,
  organization_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  email text check (email is null or char_length(email) <= 254),
  role text not null default 'client_admin'
    check (role in ('client_admin', 'client_viewer')),
  added_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (brand_id, user_id),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists brand_members_user_idx
  on public.brand_members (user_id);

create index if not exists brand_members_org_idx
  on public.brand_members (organization_id, brand_id);

create table if not exists public.brand_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  email text not null check (
    char_length(email) <= 254
    and email = lower(btrim(email))
    and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
  ),
  role text not null default 'client_admin'
    check (role in ('client_admin', 'client_viewer')),
  invited_by uuid references auth.users (id) on delete set null,
  accepted_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  constraint brand_invites_brand_email_key unique (brand_id, email),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists brand_invites_email_idx
  on public.brand_invites (email) where accepted_at is null;

-- Is the caller a client user of this brand? SECURITY DEFINER so the
-- policies that use it don't recurse into brand_members' own policies.
create or replace function public.is_brand_client(brand uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.brand_members m
    where m.brand_id = brand and m.user_id = (select auth.uid())
  );
$$;

-- Can the caller upload, send requests and approve for this brand?
create or replace function public.is_brand_client_admin(brand uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.brand_members m
    where m.brand_id = brand
      and m.user_id = (select auth.uid())
      and m.role = 'client_admin'
  );
$$;

-- Agency staff of the organization that owns this brand?
create or replace function public.is_brand_staff(brand uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.brands b
    where b.id = brand and public.can_write_org(b.organization_id)
  );
$$;

-- Turns the caller's pending invites into brand memberships. Only for a
-- confirmed email address, so nobody can claim an invite by typing
-- someone else's email at sign-up. Returns how many brands were added.
create or replace function public.accept_brand_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  user_email text;
  added integer := 0;
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  select lower(u.email) into user_email
  from auth.users u
  where u.id = uid and u.email_confirmed_at is not null;
  if user_email is null then
    return 0;
  end if;

  with pending as (
    update public.brand_invites i
    set accepted_at = now(), accepted_by = uid
    where i.email = user_email and i.accepted_at is null
    returning i.brand_id, i.organization_id, i.role, i.invited_by
  ), added_rows as (
    insert into public.brand_members (
      brand_id, organization_id, user_id, email, role, added_by
    )
    select p.brand_id, p.organization_id, uid, user_email, p.role,
      p.invited_by
    from pending p
    on conflict (brand_id, user_id) do update set role = excluded.role
    returning 1
  )
  select count(*) into added from added_rows;
  return added;
end;
$$;

-- ---------------------------------------------------------------------------
-- Documents
-- ---------------------------------------------------------------------------
create table if not exists public.uploaded_files (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  file_name text not null
    check (char_length(btrim(file_name)) between 1 and 255),
  -- Path inside the "client-files" bucket. Always starts with the brand.
  storage_path text not null unique
    check (char_length(storage_path) <= 500),
  mime_type text check (mime_type is null or char_length(mime_type) <= 120),
  size_bytes bigint not null
    check (size_bytes between 0 and 26214400),
  category text not null default 'other' check (
    category in (
      'sku_master', 'marketplace_report', 'catalogue', 'brand_assets',
      'legal', 'report', 'other'
    )
  ),
  note text check (note is null or char_length(note) <= 500),
  uploaded_side text not null check (uploaded_side in ('agency', 'client')),
  uploaded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint uploaded_files_path_in_brand
    check (storage_path like brand_id::text || '/%'),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists uploaded_files_brand_idx
  on public.uploaded_files (brand_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Client requests
-- ---------------------------------------------------------------------------
create table if not exists public.client_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  title text not null check (char_length(btrim(title)) between 3 and 200),
  details text check (details is null or char_length(details) <= 4000),
  category text not null default 'other' check (
    category in (
      'listing', 'pricing', 'inventory', 'ads', 'creative', 'report',
      'other'
    )
  ),
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'done', 'declined')),
  response text check (response is null or char_length(response) <= 2000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists client_requests_org_idx
  on public.client_requests (organization_id, status, created_at desc);

create index if not exists client_requests_brand_idx
  on public.client_requests (brand_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Approvals (deliverables sent to the client for sign-off)
-- ---------------------------------------------------------------------------
create table if not exists public.approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  title text not null check (char_length(btrim(title)) between 3 and 200),
  kind text not null default 'other' check (
    kind in (
      'listing_content', 'report', 'creative', 'pricing', 'plan', 'other'
    )
  ),
  -- What the client is asked to approve, as plain text.
  content text check (content is null or char_length(content) <= 20000),
  file_id uuid references public.uploaded_files (id) on delete set null,
  status text not null default 'pending' check (
    status in ('pending', 'approved', 'changes_requested', 'withdrawn')
  ),
  client_comment text
    check (client_comment is null or char_length(client_comment) <= 2000),
  requested_by uuid references auth.users (id) on delete set null,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists approvals_org_idx
  on public.approvals (organization_id, status, created_at desc);

create index if not exists approvals_brand_idx
  on public.approvals (brand_id, created_at desc);

-- A client approves or asks for changes. Only pending items, only for a
-- client_admin of that brand.
create or replace function public.decide_approval(
  approval uuid, decision text, comment text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_brand uuid;
begin
  if decision not in ('approved', 'changes_requested') then
    raise exception 'Unknown decision' using errcode = '22023';
  end if;
  if decision = 'changes_requested'
    and coalesce(char_length(btrim(comment)), 0) < 3 then
    raise exception 'Say what should change' using errcode = '22023';
  end if;
  select a.brand_id into target_brand
  from public.approvals a
  where a.id = approval and a.status = 'pending';
  if target_brand is null
    or not public.is_brand_client_admin(target_brand) then
    raise exception 'Not found or already decided' using errcode = '42501';
  end if;
  update public.approvals
  set status = decision,
    client_comment = nullif(btrim(left(comment, 2000)), ''),
    decided_by = auth.uid(),
    decided_at = now(),
    updated_at = now()
  where id = approval;
end;
$$;

-- ---------------------------------------------------------------------------
-- Phase 2: subscriptions and AI usage
-- ---------------------------------------------------------------------------
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  plan_name text not null
    check (char_length(btrim(plan_name)) between 2 and 80),
  services text[] not null default '{}' check (
    services <@ array[
      'onboarding', 'catalogue', 'listings', 'pricing', 'inventory',
      'ads', 'creatives', 'research', 'performance', 'reports',
      'account_management'
    ]::text[]
  ),
  monthly_fee numeric(12, 2) not null default 0 check (monthly_fee >= 0),
  currency char(3) not null default 'INR',
  billing_cycle text not null default 'monthly'
    check (billing_cycle in ('monthly', 'quarterly', 'yearly')),
  status text not null default 'active'
    check (status in ('trial', 'active', 'paused', 'cancelled')),
  started_on date not null default current_date,
  renews_on date,
  -- Optional monthly AI spend limit in US dollars, for alerts.
  ai_budget_usd numeric(10, 2) check (ai_budget_usd is null
    or ai_budget_usd >= 0),
  notes text check (notes is null or char_length(notes) <= 1000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

-- One live plan per brand; cancelled ones stay as history.
create unique index if not exists subscriptions_one_live_per_brand
  on public.subscriptions (brand_id) where status <> 'cancelled';

create index if not exists subscriptions_org_idx
  on public.subscriptions (organization_id, status);

create table if not exists public.usage_logs (
  id bigint generated always as identity primary key,
  organization_id uuid not null
    references public.organizations (id) on delete cascade,
  -- Null for agency-level work such as prospecting.
  brand_id uuid references public.brands (id) on delete set null,
  agent text not null check (char_length(agent) between 2 and 60),
  model text not null check (char_length(model) between 2 and 80),
  input_tokens integer not null default 0 check (input_tokens >= 0),
  output_tokens integer not null default 0 check (output_tokens >= 0),
  cache_read_tokens integer not null default 0
    check (cache_read_tokens >= 0),
  cache_write_tokens integer not null default 0
    check (cache_write_tokens >= 0),
  web_searches integer not null default 0 check (web_searches >= 0),
  cost_usd numeric(12, 6) not null default 0 check (cost_usd >= 0),
  user_id uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists usage_logs_org_idx
  on public.usage_logs (organization_id, created_at desc);

create index if not exists usage_logs_brand_idx
  on public.usage_logs (brand_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security for the new tables
-- ---------------------------------------------------------------------------
alter table public.brand_members enable row level security;

alter table public.brand_invites enable row level security;

alter table public.uploaded_files enable row level security;

alter table public.client_requests enable row level security;

alter table public.approvals enable row level security;

alter table public.subscriptions enable row level security;

alter table public.usage_logs enable row level security;

-- brand_members: staff see and manage; a client sees their own rows.
drop policy if exists "staff read brand members" on public.brand_members;

create policy "staff read brand members" on public.brand_members
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "clients read own membership"
  on public.brand_members;

create policy "clients read own membership" on public.brand_members
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "staff update brand members" on public.brand_members;

create policy "staff update brand members" on public.brand_members
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete brand members" on public.brand_members;

create policy "staff delete brand members" on public.brand_members
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- brand_invites: agency staff only.
drop policy if exists "staff read brand invites" on public.brand_invites;

create policy "staff read brand invites" on public.brand_invites
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert brand invites" on public.brand_invites;

create policy "staff insert brand invites" on public.brand_invites
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and invited_by = (select auth.uid())
    and accepted_at is null
  );

drop policy if exists "staff delete brand invites" on public.brand_invites;

create policy "staff delete brand invites" on public.brand_invites
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- uploaded_files
drop policy if exists "staff read uploaded files" on public.uploaded_files;

create policy "staff read uploaded files" on public.uploaded_files
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "brand clients read uploaded files"
  on public.uploaded_files;

create policy "brand clients read uploaded files" on public.uploaded_files
  for select to authenticated
  using (public.is_brand_client(brand_id));

drop policy if exists "staff insert uploaded files"
  on public.uploaded_files;

create policy "staff insert uploaded files" on public.uploaded_files
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and uploaded_by = (select auth.uid())
    and uploaded_side = 'agency'
  );

drop policy if exists "brand clients insert uploaded files"
  on public.uploaded_files;

create policy "brand clients insert uploaded files"
  on public.uploaded_files
  for insert to authenticated
  with check (
    public.is_brand_client_admin(brand_id)
    and uploaded_by = (select auth.uid())
    and uploaded_side = 'client'
  );

drop policy if exists "staff delete uploaded files"
  on public.uploaded_files;

create policy "staff delete uploaded files" on public.uploaded_files
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- client_requests
drop policy if exists "staff read client requests"
  on public.client_requests;

create policy "staff read client requests" on public.client_requests
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "brand clients read client requests"
  on public.client_requests;

create policy "brand clients read client requests"
  on public.client_requests
  for select to authenticated
  using (public.is_brand_client(brand_id));

drop policy if exists "brand clients insert client requests"
  on public.client_requests;

create policy "brand clients insert client requests"
  on public.client_requests
  for insert to authenticated
  with check (
    public.is_brand_client_admin(brand_id)
    and created_by = (select auth.uid())
    and status = 'open'
    and response is null
    and resolved_at is null
  );

drop policy if exists "staff update client requests"
  on public.client_requests;

create policy "staff update client requests" on public.client_requests
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete client requests"
  on public.client_requests;

create policy "staff delete client requests" on public.client_requests
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- approvals: staff create and withdraw; clients decide through
-- decide_approval().
drop policy if exists "staff read approvals" on public.approvals;

create policy "staff read approvals" on public.approvals
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "brand clients read approvals" on public.approvals;

create policy "brand clients read approvals" on public.approvals
  for select to authenticated
  using (public.is_brand_client(brand_id) and status <> 'withdrawn');

drop policy if exists "staff insert approvals" on public.approvals;

create policy "staff insert approvals" on public.approvals
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and requested_by = (select auth.uid())
    and status = 'pending'
    and decided_by is null
  );

drop policy if exists "staff update approvals" on public.approvals;

create policy "staff update approvals" on public.approvals
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete approvals" on public.approvals;

create policy "staff delete approvals" on public.approvals
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- subscriptions: staff manage; a client can see its own plan.
drop policy if exists "staff read subscriptions" on public.subscriptions;

create policy "staff read subscriptions" on public.subscriptions
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "brand clients read subscriptions"
  on public.subscriptions;

create policy "brand clients read subscriptions" on public.subscriptions
  for select to authenticated
  using (public.is_brand_client(brand_id));

drop policy if exists "staff insert subscriptions" on public.subscriptions;

create policy "staff insert subscriptions" on public.subscriptions
  for insert to authenticated
  with check (
    public.has_org_role(
      organization_id, array['owner', 'admin']::public.org_role[]
    )
    and created_by = (select auth.uid())
  );

drop policy if exists "staff update subscriptions" on public.subscriptions;

create policy "staff update subscriptions" on public.subscriptions
  for update to authenticated
  using (
    public.has_org_role(
      organization_id, array['owner', 'admin']::public.org_role[]
    )
  )
  with check (
    public.has_org_role(
      organization_id, array['owner', 'admin']::public.org_role[]
    )
  );

-- usage_logs: append-only, agency staff only.
drop policy if exists "staff read usage logs" on public.usage_logs;

create policy "staff read usage logs" on public.usage_logs
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff append usage logs" on public.usage_logs;

create policy "staff append usage logs" on public.usage_logs
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and user_id = (select auth.uid())
    and (
      brand_id is null
      or exists (
        select 1 from public.brands b
        where b.id = brand_id
          and b.organization_id = usage_logs.organization_id
      )
    )
  );

-- ---------------------------------------------------------------------------
-- Read access for client users on the existing brand tables. These are
-- extra SELECT policies; the agency policies are unchanged. Nothing here
-- lets a client change data.
-- ---------------------------------------------------------------------------
-- Brands: clients don't read the table itself, because it holds the
-- agency's internal notes. client_brands() returns the safe columns.
drop policy if exists "brand clients read brands" on public.brands;

create or replace function public.client_brands()
returns table (
  id uuid,
  name text,
  category text,
  website_url text,
  country text,
  onboarding_status text,
  agency_name text,
  role text
)
language sql
stable
security definer
set search_path = ''
as $$
  select b.id, b.name, b.category, b.website_url, b.country::text,
    b.onboarding_status::text, o.name, m.role
  from public.brand_members m
  join public.brands b on b.id = m.brand_id
  join public.organizations o on o.id = b.organization_id
  where m.user_id = (select auth.uid())
  order by b.name;
$$;

drop policy if exists "brand clients read products" on public.products;

create policy "brand clients read products" on public.products
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read listing content"
  on public.listing_content;

create policy "brand clients read listing content"
  on public.listing_content
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read pi runs"
  on public.product_intelligence_runs;

create policy "brand clients read pi runs"
  on public.product_intelligence_runs
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read pi items"
  on public.product_intelligence_items;

create policy "brand clients read pi items"
  on public.product_intelligence_items
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read report uploads"
  on public.marketplace_report_uploads;

create policy "brand clients read report uploads"
  on public.marketplace_report_uploads
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read marketplace listings"
  on public.marketplace_listings;

create policy "brand clients read marketplace listings"
  on public.marketplace_listings
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read marketplace sales"
  on public.marketplace_sales;

create policy "brand clients read marketplace sales"
  on public.marketplace_sales
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read daily sales"
  on public.marketplace_sales_daily;

create policy "brand clients read daily sales"
  on public.marketplace_sales_daily
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read health checks"
  on public.marketplace_health_checks;

create policy "brand clients read health checks"
  on public.marketplace_health_checks
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read performance reports"
  on public.marketplace_performance_reports;

create policy "brand clients read performance reports"
  on public.marketplace_performance_reports
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read inventory uploads"
  on public.inventory_uploads;

create policy "brand clients read inventory uploads"
  on public.inventory_uploads
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read inventory stock"
  on public.inventory_stock;

create policy "brand clients read inventory stock"
  on public.inventory_stock
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read inventory reports"
  on public.inventory_reports;

create policy "brand clients read inventory reports"
  on public.inventory_reports
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read pricing reports"
  on public.pricing_reports;

create policy "brand clients read pricing reports"
  on public.pricing_reports
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read ads reports"
  on public.ads_reports;

create policy "brand clients read ads reports" on public.ads_reports
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read research reports"
  on public.market_research_reports;

create policy "brand clients read research reports"
  on public.market_research_reports
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "brand clients read finished audits"
  on public.audit_jobs;

create policy "brand clients read finished audits" on public.audit_jobs
  for select to authenticated
  using (public.is_brand_client(brand_id) and status = 'completed');

-- ---------------------------------------------------------------------------
-- File storage: private bucket, one folder per brand.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('client-files', 'client-files', false, 26214400)
on conflict (id) do nothing;

-- Can the caller see this brand's files (client of it, or agency staff)?
create or replace function public.can_read_brand(brand uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_brand_client(brand) or exists (
    select 1 from public.brands b
    where b.id = brand and public.is_org_member(b.organization_id)
  );
$$;

-- The brand a storage path belongs to, or null if it isn't one.
create or replace function public.brand_of_path(path text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(path, '/', 1)
      ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    then split_part(path, '/', 1)::uuid
  end;
$$;

drop policy if exists "brand files read" on storage.objects;

create policy "brand files read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'client-files'
    and public.can_read_brand(public.brand_of_path(name))
  );

drop policy if exists "brand files upload" on storage.objects;

create policy "brand files upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'client-files'
    and (
      public.is_brand_client_admin(public.brand_of_path(name))
      or public.is_brand_staff(public.brand_of_path(name))
    )
  );

drop policy if exists "brand files delete" on storage.objects;

create policy "brand files delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'client-files'
    and public.is_brand_staff(public.brand_of_path(name))
  );

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on public.brand_members, public.brand_invites,
  public.uploaded_files, public.client_requests, public.approvals,
  public.subscriptions, public.usage_logs
  from anon, authenticated;

grant select, delete on public.brand_members to authenticated;

grant update (role) on public.brand_members to authenticated;

grant select, insert, delete on public.brand_invites to authenticated;

grant select, insert, delete on public.uploaded_files to authenticated;

grant select, insert, delete on public.client_requests to authenticated;

grant update (status, response, updated_at, resolved_at)
  on public.client_requests to authenticated;

grant select, insert, delete on public.approvals to authenticated;

grant update (title, content, status, updated_at)
  on public.approvals to authenticated;

grant select, insert on public.subscriptions to authenticated;

grant update (
  plan_name, services, monthly_fee, billing_cycle, status, started_on,
  renews_on, ai_budget_usd, notes, updated_at
) on public.subscriptions to authenticated;

grant select, insert on public.usage_logs to authenticated;

revoke all on function public.is_brand_client(uuid) from anon, public;

revoke all on function public.is_brand_client_admin(uuid) from anon, public;

revoke all on function public.is_brand_staff(uuid) from anon, public;

revoke all on function public.accept_brand_invites() from anon, public;

revoke all on function public.decide_approval(uuid, text, text)
  from anon, public;

revoke all on function public.brand_of_path(text) from anon, public;

revoke all on function public.can_read_brand(uuid) from anon, public;

revoke all on function public.client_brands() from anon, public;

grant execute on function public.is_brand_client(uuid) to authenticated;

grant execute on function public.is_brand_client_admin(uuid)
  to authenticated;

grant execute on function public.is_brand_staff(uuid) to authenticated;

grant execute on function public.accept_brand_invites() to authenticated;

grant execute on function public.decide_approval(uuid, text, text)
  to authenticated;

grant execute on function public.brand_of_path(text) to authenticated;

grant execute on function public.can_read_brand(uuid) to authenticated;

grant execute on function public.client_brands() to authenticated;
$elevanx$);
-- ========== STEP 3 of 4 END ==========

-- ========== STEP 4 of 4 START (remove the temporary helper) ==========
drop schema if exists elevanx_setup cascade;
-- ========== STEP 4 of 4 END ==========
