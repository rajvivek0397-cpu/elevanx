-- ElevanX: Client Onboarding database update in 4 small steps
--
-- For the Supabase SQL Editor (and SQL tools that run one command at a
-- time). It applies
-- supabase/migrations/20261212200000_client_onboarding.sql,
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

-- ===== STEP 3 of 4 START (the whole Client Onboarding update) =====
select elevanx_setup.run($elevanx$
-- Client Onboarding agent
-- Collects what ElevanX needs from a new brand before the other agents can
-- run, and turns the brand into a ready workspace with onboarding tasks.
-- Most of the data already has a home: the SKU sheet (Product
-- Intelligence), product photos (Creative Intelligence), marketplace
-- reports, unit costs (Pricing) and stock reports (Inventory). The
-- onboarding checklist reads those tables; it does not copy them.
--
-- client_onboarding_profiles: one row per brand. Company details (legal
--   name, GSTIN, business type, trademark), brand story, target customer,
--   extra contacts, checklist items marked "not needed", Claude's request
--   message for the client, and when the workspace was set up.
-- brand_marketplace_accounts: one row per brand and marketplace. Seller or
--   store ID, account status, the person who manages it and whether the
--   ElevanX team has been given user access. Passwords, OTPs and API
--   secrets are never stored: the notes column refuses them.
--
-- Safe to run more than once: tables and indexes use IF NOT EXISTS and
-- every policy is dropped before it is created again. No triggers, DO
-- blocks or new types, so it also runs through the 4-step file in
-- supabase/sql-editor/. No line is longer than 80 characters.
-- Same tenant model as the other tables: organization_id on every row,
-- RLS, and composite foreign keys so a row can't point at another
-- tenant's brand.

create table if not exists public.client_onboarding_profiles (
  brand_id uuid primary key,
  organization_id uuid not null,
  legal_name text
    check (legal_name is null or char_length(btrim(legal_name)) <= 200),
  business_type text check (
    business_type is null
    or business_type in (
      'manufacturer', 'brand_owner', 'trader', 'reseller', 'other'
    )
  ),
  -- Indian GST number, 15 characters, e.g. 27AAPFU0939F1ZV.
  gstin text check (
    gstin is null
    or gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'
  ),
  registered_address text check (
    registered_address is null or char_length(registered_address) <= 500
  ),
  trademark_status text check (
    trademark_status is null
    or trademark_status in ('registered', 'applied', 'none', 'unknown')
  ),
  trademark_number text
    check (trademark_number is null or char_length(trademark_number) <= 40),
  brand_story text
    check (brand_story is null or char_length(brand_story) <= 2000),
  target_customer text
    check (target_customer is null or char_length(target_customer) <= 500),
  usp text check (usp is null or char_length(usp) <= 500),
  fulfilment text check (
    fulfilment is null
    or fulfilment in (
      'own_warehouse', 'marketplace', 'third_party', 'not_decided'
    )
  ),
  warehouse_city text
    check (warehouse_city is null or char_length(warehouse_city) <= 120),
  -- Extra people at the brand: [{role, name, email, phone}], up to 6.
  contacts jsonb not null default '[]'::jsonb
    check (
      jsonb_typeof(contacts) = 'array'
      and jsonb_array_length(contacts) <= 6
    ),
  -- Checklist items the team marked as not needed for this brand.
  not_needed text[] not null default '{}'
    check (
      not_needed <@ array[
        'sku_master', 'photos', 'descriptions', 'accounts',
        'reports', 'pricing', 'inventory'
      ]::text[]
    ),
  -- Claude's message asking the client for what is still missing.
  client_request jsonb check (
    client_request is null or jsonb_typeof(client_request) = 'object'
  ),
  request_inputs_hash text check (
    request_inputs_hash is null or char_length(request_inputs_hash) = 64
  ),
  request_model text
    check (request_model is null or char_length(request_model) <= 80),
  workspace_created_at timestamptz,
  updated_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create table if not exists public.brand_marketplace_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  marketplace text not null check (
    marketplace in (
      'amazon', 'flipkart', 'myntra', 'ajio', 'nykaa', 'meesho',
      'jiomart', 'tata_cliq', 'firstcry', 'blinkit', 'zepto',
      'swiggy_instamart', 'bigbasket', 'own_website', 'other'
    )
  ),
  status text not null default 'not_started'
    check (status in ('live', 'registered', 'applied', 'not_started')),
  -- Seller ID, merchant token, store name or website address. Never a
  -- password.
  seller_id text check (
    seller_id is null
    or (
      char_length(seller_id) <= 120
      and seller_id !~* 'pass\s*word|passwd|\mpwd\M|\motp\M|secret'
    )
  ),
  store_name text
    check (store_name is null or char_length(store_name) <= 120),
  contact_name text
    check (contact_name is null or char_length(contact_name) <= 120),
  contact_email text
    check (contact_email is null or char_length(contact_email) <= 254),
  contact_phone text
    check (contact_phone is null or char_length(contact_phone) <= 30),
  -- Has the brand added the ElevanX team as a user on the account?
  team_access text not null default 'none'
    check (team_access in ('none', 'requested', 'granted')),
  notes text check (
    notes is null
    or (
      char_length(notes) <= 500
      and notes !~* 'pass\s*word|passwd|\mpwd\M|\motp\M|secret'
    )
  ),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint brand_marketplace_accounts_brand_key
    unique (brand_id, marketplace),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists client_onboarding_profiles_org_idx
  on public.client_onboarding_profiles (organization_id);

create index if not exists brand_marketplace_accounts_org_idx
  on public.brand_marketplace_accounts (organization_id, brand_id);

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.client_onboarding_profiles enable row level security;

alter table public.brand_marketplace_accounts enable row level security;

-- Profiles
drop policy if exists "members read onboarding profiles"
  on public.client_onboarding_profiles;

create policy "members read onboarding profiles"
  on public.client_onboarding_profiles
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert onboarding profiles"
  on public.client_onboarding_profiles;

create policy "staff insert onboarding profiles"
  on public.client_onboarding_profiles
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and updated_by = (select auth.uid())
  );

drop policy if exists "staff update onboarding profiles"
  on public.client_onboarding_profiles;

create policy "staff update onboarding profiles"
  on public.client_onboarding_profiles
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete onboarding profiles"
  on public.client_onboarding_profiles;

create policy "staff delete onboarding profiles"
  on public.client_onboarding_profiles
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- Marketplace accounts
drop policy if exists "members read marketplace accounts"
  on public.brand_marketplace_accounts;

create policy "members read marketplace accounts"
  on public.brand_marketplace_accounts
  for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists "staff insert marketplace accounts"
  on public.brand_marketplace_accounts;

create policy "staff insert marketplace accounts"
  on public.brand_marketplace_accounts
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
  );

drop policy if exists "staff update marketplace accounts"
  on public.brand_marketplace_accounts;

create policy "staff update marketplace accounts"
  on public.brand_marketplace_accounts
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete marketplace accounts"
  on public.brand_marketplace_accounts;

create policy "staff delete marketplace accounts"
  on public.brand_marketplace_accounts
  for delete to authenticated
  using (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants: the brand and organization of a row never change.
-- ---------------------------------------------------------------------------
revoke all on public.client_onboarding_profiles from anon, authenticated;

revoke all on public.brand_marketplace_accounts from anon, authenticated;

grant select, insert, delete
  on public.client_onboarding_profiles to authenticated;

grant update (
  legal_name, business_type, gstin, registered_address, trademark_status,
  trademark_number, brand_story, target_customer, usp, fulfilment,
  warehouse_city, contacts, not_needed, client_request,
  request_inputs_hash, request_model, workspace_created_at, updated_by,
  updated_at
) on public.client_onboarding_profiles to authenticated;

grant select, insert, delete
  on public.brand_marketplace_accounts to authenticated;

grant update (
  status, seller_id, store_name, contact_name, contact_email,
  contact_phone, team_access, notes, updated_at
) on public.brand_marketplace_accounts to authenticated;
$elevanx$);
-- ========== STEP 3 of 4 END ==========

-- ========== STEP 4 of 4 START (remove the temporary helper) ==========
drop schema if exists elevanx_setup cascade;
-- ========== STEP 4 of 4 END ==========
