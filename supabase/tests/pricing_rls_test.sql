-- RLS and constraint tests for the Pricing & Market Intelligence tables.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a3', 'pa@test.local'),
  ('00000000-0000-0000-0000-0000000000b3', 'pb@test.local'),
  ('00000000-0000-0000-0000-0000000000c3', 'pc@test.local');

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
select public.create_organization('PR Org A') as org_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'PR Brand A', 'Home & Kitchen', auth.uid()) returning id as brand_a \gset
insert into public.product_intelligence_runs (organization_id, brand_id, file_name, sku_count, summary, created_by)
values (:'org_a', :'brand_a', 'skus.xlsx', 1, '{}', auth.uid()) returning id as run_a \gset
insert into public.product_intelligence_runs (organization_id, brand_id, file_name, sku_count, summary, created_by)
values (:'org_a', :'brand_a', 'skus-2.xlsx', 1, '{}', auth.uid()) returning id as run_a2 \gset

insert into public.pricing_settings (organization_id, settings, updated_by) values (:'org_a', '{"version": 1}', auth.uid());
update public.pricing_settings set settings = '{"version": 1, "targetMarginPct": 25}' where organization_id = :'org_a';
select pg_temp.expect_error(format($$insert into public.pricing_settings (organization_id, settings) values (%L, '{}')$$, :'org_a'), 'one settings row per org');
select pg_temp.expect_error(format($$update public.pricing_settings set organization_id = organization_id where organization_id = %L$$, :'org_a'), 'settings org is read-only');

insert into public.pricing_costs (organization_id, brand_id, sku, unit_cost, packaging_cost) values (:'org_a', :'brand_a', 'A1', 350, 20);
select pg_temp.expect_error(format($$insert into public.pricing_costs (organization_id, brand_id, sku, unit_cost) values (%L, %L, 'A1', 1)$$, :'org_a', :'brand_a'), 'one cost row per brand and SKU');
select pg_temp.expect_error(format($$insert into public.pricing_costs (organization_id, brand_id, sku, unit_cost) values (%L, %L, 'a2', 1)$$, :'org_a', :'brand_a'), 'SKU must be upper-case');
select pg_temp.expect_error(format($$insert into public.pricing_costs (organization_id, brand_id, sku, unit_cost) values (%L, %L, 'A3', -1)$$, :'org_a', :'brand_a'), 'cost cannot be negative');
update public.pricing_costs set unit_cost = 360 where sku = 'A1';
select pg_temp.expect_error($$update public.pricing_costs set sku = 'Z' where sku = 'A1'$$, 'cost SKU is read-only');

insert into public.competitor_prices (organization_id, brand_id, sku, marketplace, competitor, price, url, created_by)
values (:'org_a', :'brand_a', 'A1', 'amazon', 'Milton', 849, 'https://amazon.in/dp/x', auth.uid());
select pg_temp.expect_error(format($$insert into public.competitor_prices (organization_id, brand_id, sku, marketplace, competitor, price, created_by) values (%L, %L, 'A1', 'meesho', 'X', 1, auth.uid())$$, :'org_a', :'brand_a'), 'unknown marketplace');
select pg_temp.expect_error(format($$insert into public.competitor_prices (organization_id, brand_id, sku, marketplace, competitor, price, created_by) values (%L, %L, 'A1', 'amazon', 'X', 0, auth.uid())$$, :'org_a', :'brand_a'), 'price must be above 0');
select pg_temp.expect_error(format($$insert into public.competitor_prices (organization_id, brand_id, sku, marketplace, competitor, price, url, created_by) values (%L, %L, 'A1', 'amazon', 'X', 1, 'javascript:alert(1)', auth.uid())$$, :'org_a', :'brand_a'), 'url must be http(s)');
select pg_temp.expect_error(format($$insert into public.competitor_prices (organization_id, brand_id, sku, marketplace, competitor, price, created_by) values (%L, %L, 'A1', 'amazon', 'X', 1, '00000000-0000-0000-0000-0000000000b3')$$, :'org_a', :'brand_a'), 'competitor created_by spoofing');
select pg_temp.expect_error($$update public.competitor_prices set price = 1$$, 'competitor prices are not edited');

insert into public.pricing_reports (organization_id, brand_id, run_id, report, inputs_hash, created_by)
values (:'org_a', :'brand_a', :'run_a', '{"headline": "x"}', repeat('a', 64), auth.uid());
select pg_temp.expect_error(format($$insert into public.pricing_reports (organization_id, brand_id, run_id, report, inputs_hash, created_by) values (%L, %L, %L, '{}', %L, auth.uid())$$, :'org_a', :'brand_a', :'run_a', repeat('b', 64)), 'one report per analysis');
update public.pricing_reports set report = '{"headline": "y"}', inputs_hash = repeat('c', 64) where run_id = :'run_a';
select pg_temp.expect_error(format($$update public.pricing_reports set run_id = run_id where run_id = %L$$, :'run_a'), 'report run is read-only');

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000c3', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b3';
select public.create_organization('PR Org B') as org_b \gset
select pg_temp.expect_count('select * from public.pricing_settings', 0, 'B cannot see A settings');
select pg_temp.expect_count('select * from public.pricing_costs', 0, 'B cannot see A costs');
select pg_temp.expect_count('select * from public.competitor_prices', 0, 'B cannot see A competitor prices');
select pg_temp.expect_count('select * from public.pricing_reports', 0, 'B cannot see A reports');
select pg_temp.expect_error(format($$insert into public.pricing_costs (organization_id, brand_id, sku, unit_cost) values (%L, %L, 'B1', 1)$$, :'org_b', :'brand_a'), 'B cannot add costs to A brand');
select pg_temp.expect_error(format($$insert into public.pricing_costs (organization_id, brand_id, sku, unit_cost) values (%L, %L, 'B1', 1)$$, :'org_a', :'brand_a'), 'B cannot write into A org');
select pg_temp.expect_error(format($$insert into public.pricing_reports (organization_id, brand_id, run_id, report, inputs_hash, created_by) values (%L, %L, %L, '{}', %L, auth.uid())$$, :'org_b', :'brand_a', :'run_a2', repeat('b', 64)), 'B cannot attach a report to A analysis');
update public.pricing_costs set unit_cost = 1;
update public.pricing_settings set settings = '{}';
delete from public.competitor_prices;
delete from public.pricing_reports;
reset role;
select pg_temp.expect_count('select * from public.pricing_costs where unit_cost = 360', 1, 'B update had no effect');
select pg_temp.expect_count('select * from public.competitor_prices', 1, 'B delete had no effect');
select pg_temp.expect_count('select * from public.pricing_reports', 1, 'B report delete had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
select pg_temp.expect_count('select * from public.pricing_costs', 1, 'viewer reads A costs');
select pg_temp.expect_count('select * from public.competitor_prices', 1, 'viewer reads A competitor prices');
select pg_temp.expect_error(format($$insert into public.competitor_prices (organization_id, brand_id, sku, marketplace, competitor, price, created_by) values (%L, %L, 'A1', 'amazon', 'X', 1, auth.uid())$$, :'org_a', :'brand_a'), 'viewer cannot add competitor prices');
update public.pricing_costs set unit_cost = 1;
delete from public.competitor_prices;
reset role;
select pg_temp.expect_count('select * from public.pricing_costs where unit_cost = 360', 1, 'viewer update had no effect');
select pg_temp.expect_count('select * from public.competitor_prices', 1, 'viewer delete had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.pricing_costs', 'anon cannot read costs');
select pg_temp.expect_error('select * from public.competitor_prices', 'anon cannot read competitor prices');
reset role;

-- ---------------------------------------------------------------- cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a3';
delete from public.product_intelligence_runs where id in (:'run_a', :'run_a2');
select pg_temp.expect_count('select * from public.pricing_reports', 0, 'report removed with its analysis');
select pg_temp.expect_count('select * from public.pricing_costs', 1, 'costs stay with the brand');
reset role;

\echo 'ALL PRICING RLS TESTS PASSED'
