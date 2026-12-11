-- RLS and constraint tests for the Inventory & Warehouse tables.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a4', 'ia@test.local'),
  ('00000000-0000-0000-0000-0000000000b4', 'ib@test.local'),
  ('00000000-0000-0000-0000-0000000000c4', 'ic@test.local');

create or replace function pg_temp.expect_error(stmt text, label text) returns void
language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    raise notice 'PASS (blocked): % -> %', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL: expected an error for: %', label;
end $$;
grant execute on function pg_temp.expect_error(text, text) to anon, authenticated;

create or replace function pg_temp.expect_count(stmt text, expected bigint, label text) returns void
language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || stmt || ') s' into n;
  if n <> expected then
    raise exception 'FAIL: % expected % rows, got %', label, expected, n;
  end if;
  raise notice 'PASS: % (% rows)', label, n;
end $$;
grant execute on function pg_temp.expect_count(text, bigint, text) to anon, authenticated;

-- ---------------------------------------------------------------- user A (owner)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
select public.create_organization('Inv Org A') as org_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'Inv Brand A', 'Home & Kitchen', auth.uid()) returning id as brand_a \gset

insert into public.inventory_settings (brand_id, organization_id, settings, updated_by) values (:'brand_a', :'org_a', '{"leadTimeDays": 30}', auth.uid());
update public.inventory_settings set settings = '{"leadTimeDays": 21}' where brand_id = :'brand_a';
select pg_temp.expect_error(format($$insert into public.inventory_settings (brand_id, organization_id, settings) values (%L, %L, '{}')$$, :'brand_a', :'org_a'), 'one settings row per brand');
select pg_temp.expect_error(format($$update public.inventory_settings set brand_id = brand_id where brand_id = %L$$, :'brand_a'), 'settings brand is read-only');

insert into public.inventory_uploads (organization_id, brand_id, kind, source, file_name, row_count, sku_count, as_of, created_by)
values (:'org_a', :'brand_a', 'stock', 'amazon', 'fba.csv', 1, 1, '2026-12-10', auth.uid()) returning id as up_stock \gset
insert into public.inventory_uploads (organization_id, brand_id, kind, source, file_name, row_count, sku_count, period_start, period_end, created_by)
values (:'org_a', :'brand_a', 'sales', 'mixed', 'sales.csv', 1, 1, '2026-11-01', '2026-12-10', auth.uid()) returning id as up_sales \gset
select pg_temp.expect_error(format($$insert into public.inventory_uploads (organization_id, brand_id, kind, source, file_name, row_count, sku_count, created_by) values (%L, %L, 'returns', 'amazon', 'x', 0, 0, auth.uid())$$, :'org_a', :'brand_a'), 'unknown upload kind');
select pg_temp.expect_error(format($$insert into public.inventory_uploads (organization_id, brand_id, kind, source, file_name, row_count, sku_count, created_by) values (%L, %L, 'stock', 'meesho', 'x', 0, 0, auth.uid())$$, :'org_a', :'brand_a'), 'unknown upload source');
select pg_temp.expect_error(format($$insert into public.inventory_uploads (organization_id, brand_id, kind, source, file_name, row_count, sku_count, period_start, period_end, created_by) values (%L, %L, 'sales', 'amazon', 'x', 0, 0, '2026-12-10', '2026-12-01', auth.uid())$$, :'org_a', :'brand_a'), 'period must run forwards');
select pg_temp.expect_error(format($$insert into public.inventory_uploads (organization_id, brand_id, kind, source, file_name, row_count, sku_count, created_by) values (%L, %L, 'stock', 'amazon', 'x', 0, 0, '00000000-0000-0000-0000-0000000000b4')$$, :'org_a', :'brand_a'), 'upload created_by spoofing');
select pg_temp.expect_error(format($$update public.inventory_uploads set file_name = 'y' where id = %L$$, :'up_stock'), 'uploads are not edited');

insert into public.inventory_stock (organization_id, brand_id, upload_id, source, location, sku, available, inbound, age_0_90, age_181_365)
values (:'org_a', :'brand_a', :'up_stock', 'amazon', 'BLR7', 'SN-1', 40, 10, 30, 10);
select pg_temp.expect_error(format($$insert into public.inventory_stock (organization_id, brand_id, upload_id, source, sku, available) values (%L, %L, %L, 'amazon', 'sn-2', 1)$$, :'org_a', :'brand_a', :'up_stock'), 'stock SKU must be upper-case');
select pg_temp.expect_error(format($$insert into public.inventory_stock (organization_id, brand_id, upload_id, source, sku, available) values (%L, %L, %L, 'amazon', 'SN-2', -1)$$, :'org_a', :'brand_a', :'up_stock'), 'stock cannot be negative');
select pg_temp.expect_error(format($$insert into public.inventory_stock (organization_id, brand_id, upload_id, source, sku, available) values (%L, %L, %L, 'website', 'SN-2', 1)$$, :'org_a', :'brand_a', :'up_stock'), 'website is not a stock location');
select pg_temp.expect_error($$update public.inventory_stock set available = 1$$, 'stock lines are not edited');

insert into public.inventory_sales (organization_id, brand_id, upload_id, sku, channel, sold_on, units)
values (:'org_a', :'brand_a', :'up_sales', 'SN-1', 'amazon', '2026-12-09', 3);
select pg_temp.expect_error(format($$insert into public.inventory_sales (organization_id, brand_id, upload_id, sku, channel, sold_on, units) values (%L, %L, %L, 'SN-1', 'amazon', '2026-12-09', -1)$$, :'org_a', :'brand_a', :'up_sales'), 'units cannot be negative');
select pg_temp.expect_error(format($$insert into public.inventory_sales (organization_id, brand_id, upload_id, sku, channel, sold_on, units) values (%L, %L, %L, 'SN-1', 'warehouse', '2026-12-09', 1)$$, :'org_a', :'brand_a', :'up_sales'), 'warehouse is not a sales channel');

insert into public.inventory_reports (organization_id, brand_id, report, inputs_hash, created_by)
values (:'org_a', :'brand_a', '{"headline": "x"}', repeat('a', 64), auth.uid());
select pg_temp.expect_error(format($$insert into public.inventory_reports (organization_id, brand_id, report, inputs_hash, created_by) values (%L, %L, '{}', %L, auth.uid())$$, :'org_a', :'brand_a', repeat('b', 64)), 'one report per brand');
update public.inventory_reports set report = '{"headline": "y"}', inputs_hash = repeat('c', 64) where brand_id = :'brand_a';
select pg_temp.expect_error(format($$update public.inventory_reports set brand_id = brand_id where brand_id = %L$$, :'brand_a'), 'report brand is read-only');

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000c4', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b4';
select public.create_organization('Inv Org B') as org_b \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_b', 'Inv Brand B', 'Home & Kitchen', auth.uid()) returning id as brand_b \gset
insert into public.inventory_uploads (organization_id, brand_id, kind, source, file_name, row_count, sku_count, created_by)
values (:'org_b', :'brand_b', 'stock', 'warehouse', 'wh.csv', 0, 0, auth.uid()) returning id as up_b \gset
select pg_temp.expect_count('select * from public.inventory_settings', 0, 'B cannot see A settings');
select pg_temp.expect_count('select * from public.inventory_uploads', 1, 'B sees only its own uploads');
select pg_temp.expect_count('select * from public.inventory_stock', 0, 'B cannot see A stock');
select pg_temp.expect_count('select * from public.inventory_sales', 0, 'B cannot see A sales');
select pg_temp.expect_count('select * from public.inventory_reports', 0, 'B cannot see A reports');
select pg_temp.expect_error(format($$insert into public.inventory_stock (organization_id, brand_id, upload_id, source, sku, available) values (%L, %L, %L, 'warehouse', 'X', 1)$$, :'org_b', :'brand_a', :'up_b'), 'B cannot add stock to A brand');
select pg_temp.expect_error(format($$insert into public.inventory_stock (organization_id, brand_id, upload_id, source, sku, available) values (%L, %L, %L, 'warehouse', 'X', 1)$$, :'org_b', :'brand_b', :'up_stock'), 'B cannot attach stock to A upload');
select pg_temp.expect_error(format($$insert into public.inventory_sales (organization_id, brand_id, upload_id, sku, channel, sold_on, units) values (%L, %L, %L, 'X', 'amazon', '2026-12-01', 1)$$, :'org_a', :'brand_a', :'up_sales'), 'B cannot write into A org');
update public.inventory_settings set settings = '{}';
delete from public.inventory_stock;
delete from public.inventory_sales;
delete from public.inventory_uploads where organization_id = :'org_a';
delete from public.inventory_reports;
reset role;
select pg_temp.expect_count($$select * from public.inventory_settings where settings ->> 'leadTimeDays' = '21'$$, 1, 'B update had no effect');
select pg_temp.expect_count('select * from public.inventory_stock', 1, 'B stock delete had no effect');
select pg_temp.expect_count('select * from public.inventory_sales', 1, 'B sales delete had no effect');
select pg_temp.expect_count('select * from public.inventory_reports', 1, 'B report delete had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c4';
select pg_temp.expect_count('select * from public.inventory_stock', 1, 'viewer reads A stock');
select pg_temp.expect_count('select * from public.inventory_sales', 1, 'viewer reads A sales');
select pg_temp.expect_error(format($$insert into public.inventory_uploads (organization_id, brand_id, kind, source, file_name, row_count, sku_count, created_by) values (%L, %L, 'stock', 'amazon', 'x', 0, 0, auth.uid())$$, :'org_a', :'brand_a'), 'viewer cannot upload');
delete from public.inventory_uploads;
reset role;
select pg_temp.expect_count('select * from public.inventory_uploads where organization_id = ' || quote_literal(:'org_a'), 2, 'viewer delete had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.inventory_stock', 'anon cannot read stock');
select pg_temp.expect_error('select * from public.inventory_sales', 'anon cannot read sales');
reset role;

-- ---------------------------------------------------------------- cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a4';
delete from public.inventory_uploads where id = :'up_stock';
select pg_temp.expect_count('select * from public.inventory_stock', 0, 'stock lines removed with their upload');
select pg_temp.expect_count('select * from public.inventory_sales', 1, 'sales stay');
delete from public.brands where id = :'brand_a';
select pg_temp.expect_count('select * from public.inventory_sales', 0, 'sales removed with the brand');
select pg_temp.expect_count('select * from public.inventory_reports', 0, 'report removed with the brand');
select pg_temp.expect_count('select * from public.inventory_settings', 0, 'settings removed with the brand');
reset role;

\echo 'ALL INVENTORY RLS TESTS PASSED'
