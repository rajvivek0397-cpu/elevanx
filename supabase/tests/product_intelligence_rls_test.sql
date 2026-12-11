-- RLS and constraint tests for the Product Intelligence tables.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'pa@test.local'),
  ('00000000-0000-0000-0000-0000000000b1', 'pb@test.local'),
  ('00000000-0000-0000-0000-0000000000c1', 'pc@test.local');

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.create_organization('PI Org A') as org_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'PI Brand A', 'Home & Kitchen', auth.uid()) returning id as brand_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'PI Brand A2', 'Home & Kitchen', auth.uid()) returning id as brand_a2 \gset

insert into public.product_intelligence_runs (organization_id, brand_id, file_name, sku_count, summary, created_by)
values (:'org_a', :'brand_a', 'skus.xlsx', 1, '{"averageReadiness": 70}', auth.uid()) returning id as run_a \gset

insert into public.product_intelligence_items
  (organization_id, run_id, brand_id, line, sku, name, completeness, readiness, content_hash)
values (:'org_a', :'run_a', :'brand_a', 2, 'A1', 'Lunch box', 80, 70, repeat('a', 64)) returning id as item_a \gset

select pg_temp.expect_error(
  format($$insert into public.product_intelligence_runs (organization_id, brand_id, file_name, sku_count, created_by) values (%L, %L, 'x.csv', 1, '00000000-0000-0000-0000-0000000000b1')$$, :'org_a', :'brand_a'),
  'run created_by spoofing');
select pg_temp.expect_error(
  format($$insert into public.product_intelligence_runs (organization_id, brand_id, file_name, sku_count, created_by, status) values (%L, %L, 'x.csv', 1, auth.uid(), 'completed')$$, :'org_a', :'brand_a'),
  'run cannot be inserted as completed');
select pg_temp.expect_error(
  format($$insert into public.product_intelligence_items (organization_id, run_id, brand_id, line, sku, name, completeness, readiness, content_hash) values (%L, %L, %L, 3, 'A2', 'x', 1, 1, %L)$$, :'org_a', :'run_a', :'brand_a2', repeat('b', 64)),
  'item brand must match its run');
select pg_temp.expect_error(
  format($$insert into public.product_intelligence_items (organization_id, run_id, brand_id, line, sku, name, completeness, readiness, content_hash, ai) values (%L, %L, %L, 3, 'A2', 'x', 1, 1, %L, '{}')$$, :'org_a', :'run_a', :'brand_a', repeat('b', 64)),
  'item cannot be inserted with AI results');
select pg_temp.expect_error(
  format($$insert into public.product_intelligence_items (organization_id, run_id, brand_id, line, sku, name, completeness, readiness, content_hash) values (%L, %L, %L, 3, 'A2', 'x', 101, 1, %L)$$, :'org_a', :'run_a', :'brand_a', repeat('b', 64)),
  'completeness above 100');

-- The AI step may write its own fields only.
update public.product_intelligence_items set ai = '{"priority": "high"}', ai_model = 'claude-haiku-5-5' where id = :'item_a';
update public.product_intelligence_runs set status = 'completed', insights = '{}' where id = :'run_a';
select pg_temp.expect_count($$select * from public.product_intelligence_items where ai is not null$$, 1, 'staff can save AI results');
select pg_temp.expect_error(format($$update public.product_intelligence_items set readiness = 100 where id = %L$$, :'item_a'), 'rule scores are read-only');
select pg_temp.expect_error(format($$update public.product_intelligence_runs set summary = '{}' where id = %L$$, :'run_a'), 'run summary is read-only');
select pg_temp.expect_error(format($$update public.product_intelligence_runs set organization_id = organization_id where id = %L$$, :'run_a'), 'run tenant is read-only');

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000c1', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select public.create_organization('PI Org B') as org_b \gset
select pg_temp.expect_count('select * from public.product_intelligence_runs', 0, 'B cannot see A runs');
select pg_temp.expect_count('select * from public.product_intelligence_items', 0, 'B cannot see A items');
select pg_temp.expect_error(
  format($$insert into public.product_intelligence_runs (organization_id, brand_id, file_name, sku_count, created_by) values (%L, %L, 'x.csv', 1, auth.uid())$$, :'org_b', :'brand_a'),
  'B cannot attach a run to A brand');
select pg_temp.expect_error(
  format($$insert into public.product_intelligence_items (organization_id, run_id, brand_id, line, sku, name, completeness, readiness, content_hash) values (%L, %L, %L, 3, 'B1', 'x', 1, 1, %L)$$, :'org_b', :'run_a', :'brand_a', repeat('c', 64)),
  'B cannot add items to A run');
update public.product_intelligence_items set ai = '{"hijacked": true}';
delete from public.product_intelligence_runs;
reset role;
select pg_temp.expect_count($$select * from public.product_intelligence_items where ai ? 'hijacked'$$, 0, 'B update had no effect');
select pg_temp.expect_count('select * from public.product_intelligence_runs', 1, 'B delete had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.expect_count('select * from public.product_intelligence_items', 1, 'viewer reads A items');
select pg_temp.expect_error(
  format($$insert into public.product_intelligence_runs (organization_id, brand_id, file_name, sku_count, created_by) values (%L, %L, 'x.csv', 1, auth.uid())$$, :'org_a', :'brand_a'),
  'viewer cannot create runs');
update public.product_intelligence_items set ai = '{"viewer": true}';
reset role;
select pg_temp.expect_count($$select * from public.product_intelligence_items where ai ? 'viewer'$$, 0, 'viewer update had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.product_intelligence_runs', 'anon cannot read runs');
reset role;

-- ---------------------------------------------------------------- brand delete cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
delete from public.brands where id = :'brand_a';
select pg_temp.expect_count('select * from public.product_intelligence_runs', 0, 'runs removed with their brand');
select pg_temp.expect_count('select * from public.product_intelligence_items', 0, 'items removed with their brand');
reset role;

\echo 'ALL PRODUCT INTELLIGENCE RLS TESTS PASSED'
