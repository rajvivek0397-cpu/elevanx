-- RLS and constraint tests for the marketplace report tables.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a6', 'ma@test.local'),
  ('00000000-0000-0000-0000-0000000000b6', 'mb@test.local'),
  ('00000000-0000-0000-0000-0000000000c6', 'mc@test.local');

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
select public.create_organization('Mp Org A') as org_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'Mp Brand A', 'Home & Kitchen', auth.uid()) returning id as brand_a \gset

insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, created_by)
values (:'org_a', :'brand_a', 'amazon', 'listings', 'listings.txt', 1, 1, auth.uid()) returning id as up_list \gset
insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, period_start, period_end, created_by)
values (:'org_a', :'brand_a', 'amazon', 'sales', 'business.csv', 1, 1, '2026-11-11', '2026-12-10', auth.uid()) returning id as up_sales \gset
select pg_temp.expect_error(format($$insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, created_by) values (%L, %L, 'meesho', 'listings', 'x', 0, 0, auth.uid())$$, :'org_a', :'brand_a'), 'unknown marketplace');
select pg_temp.expect_error(format($$insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, created_by) values (%L, %L, 'amazon', 'sales', 'x', 0, 0, auth.uid())$$, :'org_a', :'brand_a'), 'sales report needs a period');
select pg_temp.expect_error(format($$insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, period_start, period_end, created_by) values (%L, %L, 'amazon', 'sales', 'x', 0, 0, '2026-12-10', '2026-12-01', auth.uid())$$, :'org_a', :'brand_a'), 'period must run forwards');
select pg_temp.expect_error(format($$insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, created_by) values (%L, %L, 'amazon', 'listings', 'x', 0, 0, '00000000-0000-0000-0000-0000000000b6')$$, :'org_a', :'brand_a'), 'upload created_by spoofing');
select pg_temp.expect_error(format($$update public.marketplace_report_uploads set file_name = 'y' where id = %L$$, :'up_list'), 'uploads are not edited');

insert into public.marketplace_listings (organization_id, brand_id, upload_id, marketplace, sku, listing_id, price, mrp, quantity, status, status_detail)
values (:'org_a', :'brand_a', :'up_list', 'amazon', 'SN-1', 'B0SAMPLE1', 899, 1299, 0, 'suppressed', 'Search Suppressed');
select pg_temp.expect_error(format($$insert into public.marketplace_listings (organization_id, brand_id, upload_id, marketplace, sku, status) values (%L, %L, %L, 'amazon', 'sn-2', 'active')$$, :'org_a', :'brand_a', :'up_list'), 'listing SKU must be upper-case');
select pg_temp.expect_error(format($$insert into public.marketplace_listings (organization_id, brand_id, upload_id, marketplace, sku, status) values (%L, %L, %L, 'amazon', 'SN-2', 'deleted')$$, :'org_a', :'brand_a', :'up_list'), 'unknown listing status');
select pg_temp.expect_error(format($$insert into public.marketplace_listings (organization_id, brand_id, upload_id, marketplace, sku, status, price) values (%L, %L, %L, 'amazon', 'SN-2', 'active', -1)$$, :'org_a', :'brand_a', :'up_list'), 'price cannot be negative');
select pg_temp.expect_error($$update public.marketplace_listings set price = 1$$, 'listings are not edited');

insert into public.marketplace_sales (organization_id, brand_id, upload_id, marketplace, sku, units, revenue, sessions, buy_box_pct)
values (:'org_a', :'brand_a', :'up_sales', 'amazon', 'SN-1', 30, 26970, 900, 92.5);
select pg_temp.expect_error(format($$insert into public.marketplace_sales (organization_id, brand_id, upload_id, marketplace, sku, units, buy_box_pct) values (%L, %L, %L, 'amazon', 'SN-1', 1, 120)$$, :'org_a', :'brand_a', :'up_sales'), 'buy box is a percentage');
select pg_temp.expect_error(format($$insert into public.marketplace_sales (organization_id, brand_id, upload_id, marketplace, sku, units) values (%L, %L, %L, 'amazon', 'SN-1', -1)$$, :'org_a', :'brand_a', :'up_sales'), 'units cannot be negative');

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000c6', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b6';
select public.create_organization('Mp Org B') as org_b \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_b', 'Mp Brand B', 'Home & Kitchen', auth.uid()) returning id as brand_b \gset
insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, created_by)
values (:'org_b', :'brand_b', 'flipkart', 'listings', 'fk.csv', 0, 0, auth.uid()) returning id as up_b \gset
select pg_temp.expect_count('select * from public.marketplace_report_uploads', 1, 'B sees only its own uploads');
select pg_temp.expect_count('select * from public.marketplace_listings', 0, 'B cannot see A listings');
select pg_temp.expect_count('select * from public.marketplace_sales', 0, 'B cannot see A sales');
select pg_temp.expect_error(format($$insert into public.marketplace_listings (organization_id, brand_id, upload_id, marketplace, sku, status) values (%L, %L, %L, 'flipkart', 'X', 'active')$$, :'org_b', :'brand_a', :'up_b'), 'B cannot add listings to A brand');
select pg_temp.expect_error(format($$insert into public.marketplace_listings (organization_id, brand_id, upload_id, marketplace, sku, status) values (%L, %L, %L, 'flipkart', 'X', 'active')$$, :'org_b', :'brand_b', :'up_list'), 'B cannot attach listings to A upload');
select pg_temp.expect_error(format($$insert into public.marketplace_sales (organization_id, brand_id, upload_id, marketplace, sku, units) values (%L, %L, %L, 'amazon', 'X', 1)$$, :'org_a', :'brand_a', :'up_sales'), 'B cannot write into A org');
delete from public.marketplace_listings;
delete from public.marketplace_sales;
delete from public.marketplace_report_uploads where organization_id = :'org_a';
reset role;
select pg_temp.expect_count('select * from public.marketplace_listings', 1, 'B listings delete had no effect');
select pg_temp.expect_count('select * from public.marketplace_sales', 1, 'B sales delete had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c6';
select pg_temp.expect_count('select * from public.marketplace_listings', 1, 'viewer reads A listings');
select pg_temp.expect_error(format($$insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, created_by) values (%L, %L, 'amazon', 'listings', 'x', 0, 0, auth.uid())$$, :'org_a', :'brand_a'), 'viewer cannot upload');
delete from public.marketplace_report_uploads;
reset role;
select pg_temp.expect_count('select * from public.marketplace_report_uploads where organization_id = ' || quote_literal(:'org_a'), 2, 'viewer delete had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.marketplace_listings', 'anon cannot read listings');
select pg_temp.expect_error('select * from public.marketplace_sales', 'anon cannot read sales');
reset role;

-- ---------------------------------------------------------------- cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a6';
delete from public.marketplace_report_uploads where id = :'up_list';
select pg_temp.expect_count('select * from public.marketplace_listings', 0, 'listings removed with their upload');
select pg_temp.expect_count('select * from public.marketplace_sales', 1, 'sales stay');
delete from public.brands where id = :'brand_a';
select pg_temp.expect_count('select * from public.marketplace_sales', 0, 'sales removed with the brand');
reset role;

\echo 'ALL MARKETPLACE REPORT RLS TESTS PASSED'
