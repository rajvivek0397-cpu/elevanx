-- ElevanX: Returns & RTO Intelligence, in 4 small steps
--
-- For the Supabase SQL Editor (and SQL tools that run one command at a
-- time). It applies
-- supabase/migrations/20261212400000_returns_rto.sql,
-- unchanged, through a temporary helper that step 4 deletes.
--
-- What it adds: the orders, order_items and returns tables (customer
-- returns and RTO kept as separate return types), the returns_reports
-- table for Claude's recommendations, and a summary view for the command
-- centre. Each brand's client logins only see their own brand's rows.
-- It also lets "returns" reports be uploaded with the other marketplace
-- reports. It does not change or delete any existing data.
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

-- ====== STEP 3 of 4 START (the whole Returns & RTO update) ======
select elevanx_setup.run($elevanx$
-- Returns & RTO Intelligence
--
-- orders: one row per marketplace order (Amazon order ID, Flipkart order
--   item ID), with the order date, payment method (COD or prepaid),
--   delivery pincode and courier when the order report has them. Filled
--   from the same Amazon and Flipkart orders reports that are uploaded
--   under Brand audits -> Marketplace reports, so nothing is uploaded twice.
-- order_items: the SKUs and quantities in each order, with their value and
--   what happened to them (shipped, delivered, cancelled, returned, RTO).
-- returns: one row per returned order line. return_type keeps the two
--   problems apart:
--     customer_return = delivered, then sent back by the customer
--     rto = dispatched but never delivered, came back to the seller
--   Filled from the Amazon returns report, the Flipkart returns report
--   (Flipkart calls RTO "courier return") and from returned or RTO lines
--   in the orders reports. A returns report line wins over an orders
--   report line for the same order and SKU.
-- returns_reports: Claude's Returns & RTO report per brand. All the maths
--   is plain code; Claude only interprets it.
-- returns_brand_summary: a view with each brand's shipped, returned and
--   RTO units, for the agency command centre.
--
-- Every row carries organization_id and brand_id. Agency staff read and
-- write through the organization; client users of a brand (brand_members,
-- from the client portal update) can only read their own brand's rows.
-- Orders and returns belong to the report upload they came from, so
-- removing a report removes its orders and returns too.
--
-- Safe to run more than once: IF NOT EXISTS, CREATE OR REPLACE, and every
-- policy and constraint is dropped before it is created again. No line is
-- longer than 80 characters, so it also runs through the 4-step file in
-- supabase/sql-editor/. Needs the marketplace reports, marketplace
-- performance and client portal updates first.

-- ---------------------------------------------------------------------------
-- Returns reports are uploaded with the other marketplace reports
-- ---------------------------------------------------------------------------
alter table public.marketplace_report_uploads
  drop constraint if exists marketplace_report_uploads_kind_check;

alter table public.marketplace_report_uploads
  add constraint marketplace_report_uploads_kind_check
  check (kind in ('listings', 'sales', 'returns'));

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  marketplace text not null check (marketplace in ('amazon', 'flipkart')),
  marketplace_order_id text not null
    check (char_length(btrim(marketplace_order_id)) between 1 and 80),
  order_date date,
  -- The marketplace's own words, e.g. "Shipped - Returned to Seller".
  order_status text
    check (order_status is null or char_length(order_status) <= 80),
  payment_method text not null default 'unknown'
    check (payment_method in ('cod', 'prepaid', 'unknown')),
  fulfilment_channel text
    check (fulfilment_channel is null or char_length(fulfilment_channel) <= 40),
  courier_partner text
    check (courier_partner is null or char_length(courier_partner) <= 80),
  customer_pincode text
    check (customer_pincode is null or customer_pincode ~ '^[1-9][0-9]{5}$'),
  customer_city text
    check (customer_city is null or char_length(customer_city) <= 80),
  customer_state text
    check (customer_state is null or char_length(customer_state) <= 80),
  -- Value of every line in the order, in rupees.
  order_value numeric(14, 2)
    check (order_value is null or order_value >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orders_id_org_key unique (id, organization_id),
  constraint orders_brand_order_key
    unique (brand_id, marketplace, marketplace_order_id),
  foreign key (upload_id, organization_id)
    references public.marketplace_report_uploads (id, organization_id)
    on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists orders_brand_date_idx
  on public.orders (brand_id, marketplace, order_date);

create index if not exists orders_upload_idx
  on public.orders (upload_id);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  order_id uuid not null,
  -- Set by link_brand_returns() from the brand's product catalogue.
  product_id uuid references public.products (id) on delete set null,
  sku text not null
    check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  quantity integer not null check (quantity between 0 and 100000),
  -- Value of the line (all units), in rupees.
  item_value numeric(14, 2)
    check (item_value is null or item_value >= 0),
  item_status text not null default 'shipped' check (
    item_status in (
      'pending', 'shipped', 'delivered', 'cancelled', 'returned', 'rto'
    )
  ),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint order_items_order_sku_key unique (order_id, sku),
  foreign key (order_id, organization_id)
    references public.orders (id, organization_id) on delete cascade,
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists order_items_brand_sku_idx
  on public.order_items (brand_id, sku);

create index if not exists order_items_product_idx
  on public.order_items (product_id);

-- ---------------------------------------------------------------------------
-- Returns and RTO
-- ---------------------------------------------------------------------------
create table if not exists public.returns (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null,
  upload_id uuid not null,
  marketplace text not null check (marketplace in ('amazon', 'flipkart')),
  -- Filled in when the order is in an uploaded orders report.
  order_id uuid,
  marketplace_order_id text not null
    check (char_length(btrim(marketplace_order_id)) between 1 and 80),
  marketplace_return_id text
    check (
      marketplace_return_id is null
      or char_length(marketplace_return_id) <= 80
    ),
  -- Set by link_brand_returns() from the brand's product catalogue.
  product_id uuid references public.products (id) on delete set null,
  sku text not null
    check (char_length(sku) between 1 and 64 and sku = upper(btrim(sku))),
  return_type text not null
    check (return_type in ('customer_return', 'rto')),
  -- The marketplace's own words, e.g. "DAMAGED_BY_CARRIER".
  return_reason text
    check (return_reason is null or char_length(return_reason) <= 300),
  reason_category text not null default 'unknown' check (
    reason_category in (
      'damaged', 'defective', 'wrong_item', 'not_as_described',
      'quality', 'size_fit', 'no_longer_needed', 'late_delivery',
      'customer_refused', 'address_issue', 'customer_unavailable',
      'other', 'unknown'
    )
  ),
  quantity integer not null check (quantity between 1 and 100000),
  -- What the returned units sold for, in rupees.
  order_value numeric(14, 2)
    check (order_value is null or order_value >= 0),
  return_status text not null default 'requested' check (
    return_status in ('requested', 'in_transit', 'received', 'closed')
  ),
  payment_method text not null default 'unknown'
    check (payment_method in ('cod', 'prepaid', 'unknown')),
  courier_partner text
    check (courier_partner is null or char_length(courier_partner) <= 80),
  customer_pincode text
    check (customer_pincode is null or customer_pincode ~ '^[1-9][0-9]{5}$'),
  return_date date,
  source text not null
    check (source in ('returns_report', 'orders_report')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint returns_brand_line_key
    unique (brand_id, marketplace, marketplace_order_id, sku),
  foreign key (upload_id, organization_id)
    references public.marketplace_report_uploads (id, organization_id)
    on delete cascade,
  foreign key (order_id, organization_id)
    references public.orders (id, organization_id)
    on delete set null (order_id),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

create index if not exists returns_brand_idx
  on public.returns (brand_id, marketplace, return_type, return_date);

create index if not exists returns_upload_idx
  on public.returns (upload_id);

create index if not exists returns_order_idx
  on public.returns (order_id);

create index if not exists returns_product_idx
  on public.returns (product_id);

create table if not exists public.returns_reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  brand_id uuid not null unique,
  report jsonb not null check (jsonb_typeof(report) = 'object'),
  -- Hash of the numbers Claude saw, so the page can tell when they changed.
  inputs_hash text not null check (char_length(inputs_hash) = 64),
  ai_model text check (ai_model is null or char_length(ai_model) <= 80),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (brand_id, organization_id)
    references public.brands (id, organization_id) on delete cascade
);

-- Links returns to their order and product once both are known. Runs with
-- the caller's rights, so RLS limits it to brands they can write.
create or replace function public.link_brand_returns(brand uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  linked integer := 0;
  n integer;
begin
  update public.returns r
  set order_id = o.id, updated_at = now()
  from public.orders o
  where r.brand_id = brand
    and r.order_id is null
    and o.brand_id = r.brand_id
    and o.organization_id = r.organization_id
    and o.marketplace = r.marketplace
    and o.marketplace_order_id = r.marketplace_order_id;
  get diagnostics n = row_count;
  linked := linked + n;

  update public.returns r
  set product_id = p.id, updated_at = now()
  from public.products p
  where r.brand_id = brand
    and r.product_id is null
    and p.brand_id = r.brand_id
    and p.organization_id = r.organization_id
    and upper(btrim(p.sku)) = r.sku;
  get diagnostics n = row_count;
  linked := linked + n;

  update public.order_items i
  set product_id = p.id, updated_at = now()
  from public.products p
  where i.brand_id = brand
    and i.product_id is null
    and p.brand_id = i.brand_id
    and p.organization_id = i.organization_id
    and upper(btrim(p.sku)) = i.sku;
  get diagnostics n = row_count;
  return linked + n;
end;
$$;

-- Shipped, returned and RTO units per brand, for the command centre. The
-- view runs with the reader's rights (security_invoker), so RLS applies.
create or replace view public.returns_brand_summary
with (security_invoker = true)
as
with shipped as (
  select i.organization_id, i.brand_id,
    sum(i.quantity) as units,
    min(o.order_date) as first_order,
    max(o.order_date) as last_order
  from public.order_items i
  join public.orders o on o.id = i.order_id
  where i.item_status not in ('pending', 'cancelled')
  group by i.organization_id, i.brand_id
), back as (
  select r.organization_id, r.brand_id,
    sum(r.quantity) filter (where r.return_type = 'customer_return')
      as customer_units,
    sum(r.quantity) filter (where r.return_type = 'rto') as rto_units,
    sum(r.order_value) as returned_value
  from public.returns r
  group by r.organization_id, r.brand_id
)
select
  coalesce(s.brand_id, b.brand_id) as brand_id,
  coalesce(s.organization_id, b.organization_id) as organization_id,
  coalesce(s.units, 0)::bigint as shipped_units,
  coalesce(b.customer_units, 0)::bigint as customer_return_units,
  coalesce(b.rto_units, 0)::bigint as rto_units,
  coalesce(b.returned_value, 0)::numeric(14, 2) as returned_value,
  s.first_order,
  s.last_order
from shipped s
full join back b on b.brand_id = s.brand_id;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.orders enable row level security;

alter table public.order_items enable row level security;

alter table public.returns enable row level security;

alter table public.returns_reports enable row level security;

-- Orders
drop policy if exists "members read orders" on public.orders;

create policy "members read orders" on public.orders
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "brand clients read orders" on public.orders;

create policy "brand clients read orders" on public.orders
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "staff insert orders" on public.orders;

create policy "staff insert orders" on public.orders
  for insert to authenticated
  with check (public.can_write_org(organization_id));

drop policy if exists "staff update orders" on public.orders;

create policy "staff update orders" on public.orders
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete orders" on public.orders;

create policy "staff delete orders" on public.orders
  for delete to authenticated using (public.can_write_org(organization_id));

-- Order items
drop policy if exists "members read order items" on public.order_items;

create policy "members read order items" on public.order_items
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "brand clients read order items"
  on public.order_items;

create policy "brand clients read order items" on public.order_items
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "staff insert order items" on public.order_items;

create policy "staff insert order items" on public.order_items
  for insert to authenticated
  with check (public.can_write_org(organization_id));

drop policy if exists "staff update order items" on public.order_items;

create policy "staff update order items" on public.order_items
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete order items" on public.order_items;

create policy "staff delete order items" on public.order_items
  for delete to authenticated using (public.can_write_org(organization_id));

-- Returns
drop policy if exists "members read returns" on public.returns;

create policy "members read returns" on public.returns
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "brand clients read returns" on public.returns;

create policy "brand clients read returns" on public.returns
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "staff insert returns" on public.returns;

create policy "staff insert returns" on public.returns
  for insert to authenticated
  with check (public.can_write_org(organization_id));

drop policy if exists "staff update returns" on public.returns;

create policy "staff update returns" on public.returns
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete returns" on public.returns;

create policy "staff delete returns" on public.returns
  for delete to authenticated using (public.can_write_org(organization_id));

-- Returns reports (Claude)
drop policy if exists "members read returns reports"
  on public.returns_reports;

create policy "members read returns reports" on public.returns_reports
  for select to authenticated using (public.is_org_member(organization_id));

drop policy if exists "brand clients read returns reports"
  on public.returns_reports;

create policy "brand clients read returns reports"
  on public.returns_reports
  for select to authenticated using (public.is_brand_client(brand_id));

drop policy if exists "staff insert returns reports"
  on public.returns_reports;

create policy "staff insert returns reports" on public.returns_reports
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
  );

drop policy if exists "staff update returns reports"
  on public.returns_reports;

create policy "staff update returns reports" on public.returns_reports
  for update to authenticated
  using (public.can_write_org(organization_id))
  with check (public.can_write_org(organization_id));

drop policy if exists "staff delete returns reports"
  on public.returns_reports;

create policy "staff delete returns reports" on public.returns_reports
  for delete to authenticated using (public.can_write_org(organization_id));

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on public.orders, public.order_items, public.returns,
  public.returns_reports, public.returns_brand_summary
  from anon, authenticated;

grant select, insert, update, delete on public.orders, public.order_items,
  public.returns, public.returns_reports to authenticated;

grant select on public.returns_brand_summary to authenticated;

revoke all on function public.link_brand_returns(uuid) from anon, public;

grant execute on function public.link_brand_returns(uuid) to authenticated;
$elevanx$);
-- ========== STEP 3 of 4 END ==========

-- ========== STEP 4 of 4 START (remove the temporary helper) ==========
drop schema if exists elevanx_setup cascade;
-- ========== STEP 4 of 4 END ==========
