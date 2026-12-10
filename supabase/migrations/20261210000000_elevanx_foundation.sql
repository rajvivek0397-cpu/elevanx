-- ElevanX foundation schema
-- Multi-tenant: every business record belongs to an organization, and RLS
-- only lets members of that organization see or change it.
-- No table is readable by the anon role. No policy grants unrestricted access.

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.org_role as enum ('owner', 'admin', 'member', 'viewer');
create type public.org_kind as enum ('agency', 'client');
create type public.onboarding_status as enum ('not_started', 'in_progress', 'completed', 'on_hold');
create type public.audit_job_status as enum ('queued', 'running', 'completed', 'failed', 'cancelled');
create type public.task_status as enum ('open', 'in_progress', 'done');

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Organizations (tenants) and membership
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120),
  kind public.org_kind not null default 'agency',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.org_role not null default 'member',
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index organization_members_user_idx on public.organization_members (user_id);

create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();

-- Membership checks used by RLS. SECURITY DEFINER so policies on
-- organization_members do not recurse; they only ever answer about the caller.
create or replace function public.is_org_member(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = org and m.user_id = (select auth.uid())
  );
$$;

create or replace function public.has_org_role(org uuid, roles public.org_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = org
      and m.user_id = (select auth.uid())
      and m.role = any (roles)
  );
$$;

-- Staff who can change data (not read-only viewers).
create or replace function public.can_write_org(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.has_org_role(org, array['owner', 'admin', 'member']::public.org_role[]);
$$;

-- Creates an organization and makes the caller its owner, in one step.
create or replace function public.create_organization(org_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  new_id uuid;
begin
  if uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if org_name is null or char_length(btrim(org_name)) not between 2 and 120 then
    raise exception 'Organization name must be 2 to 120 characters' using errcode = '22023';
  end if;

  insert into public.organizations (name, created_by)
  values (btrim(org_name), uid)
  returning id into new_id;

  insert into public.organization_members (organization_id, user_id, role)
  values (new_id, uid, 'owner');

  return new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Brands
-- ---------------------------------------------------------------------------
create table public.brands (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  website_url text check (website_url is null or website_url ~* '^https?://'),
  category text not null check (char_length(category) between 2 and 80),
  country char(2) not null default 'IN' check (country ~ '^[A-Z]{2}$'),
  contact_name text check (contact_name is null or char_length(contact_name) <= 120),
  contact_email text check (contact_email is null or char_length(contact_email) <= 254),
  contact_phone text check (contact_phone is null or char_length(contact_phone) <= 30),
  onboarding_status public.onboarding_status not null default 'not_started',
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);
create unique index brands_org_name_unique on public.brands (organization_id, lower(btrim(name)));
create index brands_org_status_idx on public.brands (organization_id, onboarding_status);

create trigger brands_updated_at before update on public.brands
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Products
-- ---------------------------------------------------------------------------
create table public.products (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  sku text not null check (char_length(btrim(sku)) between 1 and 64),
  name text not null check (char_length(btrim(name)) between 1 and 200),
  category text check (category is null or char_length(category) <= 80),
  mrp numeric(12, 2) not null check (mrp > 0),
  selling_price numeric(12, 2) not null check (selling_price > 0),
  currency char(3) not null default 'INR',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- In India the selling price may not exceed the printed MRP.
  constraint products_price_within_mrp check (selling_price <= mrp),
  -- Keeps a product in the same organization as its brand.
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
-- One SKU per brand, case-insensitive. This is the duplicate-SKU guard.
create unique index products_brand_sku_unique on public.products (brand_id, upper(btrim(sku)));
create index products_org_sku_idx on public.products (organization_id, upper(sku));
create index products_org_category_idx on public.products (organization_id, category);

create trigger products_updated_at before update on public.products
  for each row execute function public.set_updated_at();

create table public.product_imports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  file_name text not null check (char_length(file_name) <= 255),
  total_rows integer not null check (total_rows >= 0),
  imported_rows integer not null check (imported_rows >= 0),
  duplicate_rows integer not null check (duplicate_rows >= 0),
  invalid_rows integer not null check (invalid_rows >= 0),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
create index product_imports_org_idx on public.product_imports (organization_id, created_at desc);

-- Distinct product categories visible to the caller (respects RLS).
create or replace function public.list_product_categories()
returns table (category text)
language sql
stable
security invoker
set search_path = ''
as $$
  select distinct p.category
  from public.products p
  where p.category is not null
  order by 1;
$$;

-- ---------------------------------------------------------------------------
-- Brand audit jobs (status only; no audit engine is connected yet)
-- ---------------------------------------------------------------------------
create table public.audit_jobs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  website_url text not null check (website_url ~* '^https?://'),
  status public.audit_job_status not null default 'queued',
  requested_by uuid references auth.users (id) on delete set null,
  error_message text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
create index audit_jobs_org_idx on public.audit_jobs (organization_id, created_at desc);

create trigger audit_jobs_updated_at before update on public.audit_jobs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Tasks
-- ---------------------------------------------------------------------------
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  brand_id uuid,
  title text not null check (char_length(btrim(title)) between 2 and 200),
  status public.task_status not null default 'open',
  due_date date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);
create index tasks_org_status_idx on public.tasks (organization_id, status);

create trigger tasks_updated_at before update on public.tasks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Activity log (append-only)
-- ---------------------------------------------------------------------------
create table public.activity_log (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  actor_id uuid references auth.users (id) on delete set null,
  entity_type text not null check (entity_type in ('brand', 'product', 'product_import', 'audit_job', 'task', 'organization')),
  entity_id uuid,
  action text not null check (char_length(action) between 2 and 40),
  summary text not null check (char_length(summary) between 2 and 300),
  created_at timestamptz not null default now()
);
create index activity_log_org_idx on public.activity_log (organization_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.brands enable row level security;
alter table public.products enable row level security;
alter table public.product_imports enable row level security;
alter table public.audit_jobs enable row level security;
alter table public.tasks enable row level security;
alter table public.activity_log enable row level security;

-- Organizations: members can read; owners and admins can rename.
-- Creation only through create_organization().
create policy "members read their organizations" on public.organizations
  for select to authenticated using (public.is_org_member(id));
create policy "owners and admins update organizations" on public.organizations
  for update to authenticated
  using (public.has_org_role(id, array['owner', 'admin']::public.org_role[]))
  with check (public.has_org_role(id, array['owner', 'admin']::public.org_role[]));

-- Membership: members can see who else is in their organization.
-- Invites and role changes will come through a server-side flow later.
create policy "members read memberships" on public.organization_members
  for select to authenticated using (public.is_org_member(organization_id));

-- Brands
create policy "members read brands" on public.brands
  for select to authenticated using (public.is_org_member(organization_id));
create policy "staff insert brands" on public.brands
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));
create policy "staff update brands" on public.brands
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
create policy "owners and admins delete brands" on public.brands
  for delete to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]));

-- Products
create policy "members read products" on public.products
  for select to authenticated using (public.is_org_member(organization_id));
create policy "staff insert products" on public.products
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));
create policy "staff update products" on public.products
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
create policy "staff delete products" on public.products
  for delete to authenticated using (public.can_write_org(organization_id));

-- Product imports
create policy "members read product imports" on public.product_imports
  for select to authenticated using (public.is_org_member(organization_id));
create policy "staff insert product imports" on public.product_imports
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));

-- Audit jobs
create policy "members read audit jobs" on public.audit_jobs
  for select to authenticated using (public.is_org_member(organization_id));
create policy "staff insert audit jobs" on public.audit_jobs
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and requested_by = (select auth.uid())
    and status = 'queued'
  );
create policy "staff update audit jobs" on public.audit_jobs
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

-- Tasks
create policy "members read tasks" on public.tasks
  for select to authenticated using (public.is_org_member(organization_id));
create policy "staff insert tasks" on public.tasks
  for insert to authenticated
  with check (public.can_write_org(organization_id) and created_by = (select auth.uid()));
create policy "staff update tasks" on public.tasks
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));
create policy "staff delete tasks" on public.tasks
  for delete to authenticated using (public.can_write_org(organization_id));

-- Activity log: append-only, written as yourself.
create policy "members read activity" on public.activity_log
  for select to authenticated using (public.is_org_member(organization_id));
create policy "staff append activity" on public.activity_log
  for insert to authenticated
  with check (public.can_write_org(organization_id) and actor_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Grants: nothing for anon; only what the policies above need for authenticated.
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all functions in schema public from anon, public;

revoke all on public.organizations, public.organization_members, public.brands,
  public.products, public.product_imports, public.audit_jobs, public.tasks,
  public.activity_log from authenticated;

grant select, update on public.organizations to authenticated;
grant select on public.organization_members to authenticated;
grant select, insert, update, delete on public.brands to authenticated;
grant select, insert, update, delete on public.products to authenticated;
grant select, insert on public.product_imports to authenticated;
grant select, insert, update on public.audit_jobs to authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert on public.activity_log to authenticated;

grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.has_org_role(uuid, public.org_role[]) to authenticated;
grant execute on function public.can_write_org(uuid) to authenticated;
grant execute on function public.create_organization(text) to authenticated;
grant execute on function public.list_product_categories() to authenticated;
