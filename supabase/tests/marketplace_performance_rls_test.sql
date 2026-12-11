-- RLS and constraint tests for the Marketplace Performance tables.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a7', 'pa@test.local'),
  ('00000000-0000-0000-0000-0000000000b7', 'pb@test.local'),
  ('00000000-0000-0000-0000-0000000000c7', 'pc@test.local');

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a7';
select public.create_organization('Perf Org A') as org_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'Perf Brand A', 'Home & Kitchen', auth.uid()) returning id as brand_a \gset

insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, period_start, period_end, daily_rows, created_by)
values (:'org_a', :'brand_a', 'amazon', 'sales', 'orders.csv', 1, 1, '2026-11-01', '2026-11-30', 2, auth.uid()) returning id as up_a \gset
select pg_temp.expect_error(format($$insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, period_start, period_end, daily_rows, created_by) values (%L, %L, 'amazon', 'sales', 'x', 0, 0, '2026-11-01', '2026-11-30', -1, auth.uid())$$, :'org_a', :'brand_a'), 'daily_rows cannot be negative');
select pg_temp.expect_count(format($$select * from public.marketplace_report_uploads where id = %L and daily_rows = 2$$, :'up_a'), 1, 'daily_rows saved');

insert into public.marketplace_sales_daily (organization_id, brand_id, upload_id, marketplace, sku, day, units, revenue, cancelled_units, returned_units)
values (:'org_a', :'brand_a', :'up_a', 'amazon', 'SN-1', '2026-11-02', 3, 2697, 0, 1),
       (:'org_a', :'brand_a', :'up_a', 'amazon', 'SN-1', '2026-11-03', 0, null, 1, 0);
select pg_temp.expect_error(format($$insert into public.marketplace_sales_daily (organization_id, brand_id, upload_id, marketplace, sku, day, units, cancelled_units, returned_units) values (%L, %L, %L, 'amazon', 'sn-1', '2026-11-04', 1, 0, 0)$$, :'org_a', :'brand_a', :'up_a'), 'SKU must be upper-case');
select pg_temp.expect_error(format($$insert into public.marketplace_sales_daily (organization_id, brand_id, upload_id, marketplace, sku, day, units, cancelled_units, returned_units) values (%L, %L, %L, 'amazon', 'SN-1', '2026-11-04', -1, 0, 0)$$, :'org_a', :'brand_a', :'up_a'), 'units cannot be negative');
select pg_temp.expect_error($$update public.marketplace_sales_daily set units = 9$$, 'daily lines are not edited');

insert into public.marketplace_health_checks (organization_id, brand_id, marketplace, checked_on, seller_rating, order_defect_pct, account_health_score, created_by)
values (:'org_a', :'brand_a', 'amazon', '2026-12-10', 4.3, 0.8, 240, auth.uid()) returning id as hc_a \gset
select pg_temp.expect_error(format($$insert into public.marketplace_health_checks (organization_id, brand_id, marketplace, checked_on, seller_rating, created_by) values (%L, %L, 'amazon', '2026-12-10', 6, auth.uid())$$, :'org_a', :'brand_a'), 'rating is out of 5');
select pg_temp.expect_error(format($$insert into public.marketplace_health_checks (organization_id, brand_id, marketplace, checked_on, account_health_score, created_by) values (%L, %L, 'amazon', '2026-12-10', 1200, auth.uid())$$, :'org_a', :'brand_a'), 'AHR is 0 to 1000');
select pg_temp.expect_error(format($$insert into public.marketplace_health_checks (organization_id, brand_id, marketplace, checked_on, created_by) values (%L, %L, 'amazon', '2026-12-10', '00000000-0000-0000-0000-0000000000b7')$$, :'org_a', :'brand_a'), 'health check created_by spoofing');
select pg_temp.expect_error($$update public.marketplace_health_checks set seller_rating = 5$$, 'health checks are not edited');

insert into public.marketplace_performance_reports (organization_id, brand_id, report, inputs_hash, created_by)
values (:'org_a', :'brand_a', '{"headline": "x"}', repeat('a', 64), auth.uid());
select pg_temp.expect_error(format($$insert into public.marketplace_performance_reports (organization_id, brand_id, report, inputs_hash, created_by) values (%L, %L, '{}', %L, auth.uid())$$, :'org_a', :'brand_a', repeat('b', 64)), 'one report per brand');
update public.marketplace_performance_reports set report = '{"headline": "y"}', inputs_hash = repeat('c', 64) where brand_id = :'brand_a';
select pg_temp.expect_error(format($$update public.marketplace_performance_reports set brand_id = brand_id where brand_id = %L$$, :'brand_a'), 'report brand is read-only');

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000c7', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b7';
select public.create_organization('Perf Org B') as org_b \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_b', 'Perf Brand B', 'Home & Kitchen', auth.uid()) returning id as brand_b \gset
insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, period_start, period_end, created_by)
values (:'org_b', :'brand_b', 'amazon', 'sales', 'b.csv', 0, 0, '2026-11-01', '2026-11-30', auth.uid()) returning id as up_b \gset
select pg_temp.expect_count('select * from public.marketplace_sales_daily', 0, 'B cannot see A daily sales');
select pg_temp.expect_count('select * from public.marketplace_health_checks', 0, 'B cannot see A health checks');
select pg_temp.expect_count('select * from public.marketplace_performance_reports', 0, 'B cannot see A reports');
select pg_temp.expect_error(format($$insert into public.marketplace_sales_daily (organization_id, brand_id, upload_id, marketplace, sku, day, units, cancelled_units, returned_units) values (%L, %L, %L, 'amazon', 'X', '2026-11-02', 1, 0, 0)$$, :'org_b', :'brand_b', :'up_a'), 'B cannot attach daily lines to A upload');
select pg_temp.expect_error(format($$insert into public.marketplace_sales_daily (organization_id, brand_id, upload_id, marketplace, sku, day, units, cancelled_units, returned_units) values (%L, %L, %L, 'amazon', 'X', '2026-11-02', 1, 0, 0)$$, :'org_a', :'brand_a', :'up_a'), 'B cannot write into A org');
select pg_temp.expect_error(format($$insert into public.marketplace_health_checks (organization_id, brand_id, marketplace, checked_on, seller_rating, created_by) values (%L, %L, 'amazon', '2026-12-10', 4, auth.uid())$$, :'org_b', :'brand_a'), 'B cannot add a check to A brand');
delete from public.marketplace_sales_daily;
delete from public.marketplace_health_checks;
delete from public.marketplace_performance_reports;
reset role;
select pg_temp.expect_count('select * from public.marketplace_sales_daily', 2, 'B daily delete had no effect');
select pg_temp.expect_count('select * from public.marketplace_health_checks', 1, 'B check delete had no effect');
select pg_temp.expect_count('select * from public.marketplace_performance_reports', 1, 'B report delete had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c7';
select pg_temp.expect_count('select * from public.marketplace_sales_daily', 2, 'viewer reads A daily sales');
select pg_temp.expect_count('select * from public.marketplace_health_checks', 1, 'viewer reads A health checks');
select pg_temp.expect_error(format($$insert into public.marketplace_health_checks (organization_id, brand_id, marketplace, checked_on, seller_rating, created_by) values (%L, %L, 'amazon', '2026-12-10', 4, auth.uid())$$, :'org_a', :'brand_a'), 'viewer cannot add a check');
delete from public.marketplace_health_checks;
reset role;
select pg_temp.expect_count('select * from public.marketplace_health_checks', 1, 'viewer delete had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.marketplace_sales_daily', 'anon cannot read daily sales');
select pg_temp.expect_error('select * from public.marketplace_health_checks', 'anon cannot read health checks');
reset role;

-- ---------------------------------------------------------------- cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a7';
delete from public.marketplace_report_uploads where id = :'up_a';
select pg_temp.expect_count('select * from public.marketplace_sales_daily', 0, 'daily lines removed with their upload');
delete from public.brands where id = :'brand_a';
select pg_temp.expect_count('select * from public.marketplace_health_checks', 0, 'health checks removed with the brand');
select pg_temp.expect_count('select * from public.marketplace_performance_reports', 0, 'report removed with the brand');
reset role;

\echo 'ALL MARKETPLACE PERFORMANCE RLS TESTS PASSED'
