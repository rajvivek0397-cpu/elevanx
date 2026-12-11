-- RLS and constraint tests for the Listing & Content table.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a2', 'la@test.local'),
  ('00000000-0000-0000-0000-0000000000b2', 'lb@test.local'),
  ('00000000-0000-0000-0000-0000000000c2', 'lc@test.local');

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
select public.create_organization('LC Org A') as org_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'LC Brand A', 'Home & Kitchen', auth.uid()) returning id as brand_a \gset
insert into public.product_intelligence_runs (organization_id, brand_id, file_name, sku_count, summary, created_by)
values (:'org_a', :'brand_a', 'skus.xlsx', 2, '{}', auth.uid()) returning id as run_a \gset
insert into public.product_intelligence_items
  (organization_id, run_id, brand_id, line, sku, name, completeness, readiness, content_hash)
values (:'org_a', :'run_a', :'brand_a', 2, 'A1', 'Lunch box', 80, 70, repeat('a', 64)) returning id as item_a \gset
insert into public.product_intelligence_items
  (organization_id, run_id, brand_id, line, sku, name, completeness, readiness, content_hash)
values (:'org_a', :'run_a', :'brand_a', 3, 'A2', 'Bottle', 80, 70, repeat('b', 64)) returning id as item_a2 \gset

insert into public.listing_content (organization_id, brand_id, run_id, item_id, sku, name, content, ai_content, facts_hash, created_by)
values (:'org_a', :'brand_a', :'run_a', :'item_a', 'A1', 'Lunch box', '{"amazon_title": "x"}', '{"amazon_title": "x"}', repeat('f', 64), auth.uid())
returning id as listing_a \gset

select pg_temp.expect_error(
  format($$insert into public.listing_content (organization_id, brand_id, run_id, item_id, sku, name, content, ai_content, facts_hash, created_by) values (%L, %L, %L, %L, 'A1', 'x', '{}', '{}', %L, auth.uid())$$, :'org_a', :'brand_a', :'run_a', :'item_a', repeat('f', 64)),
  'one listing per item');
select pg_temp.expect_error(
  format($$insert into public.listing_content (organization_id, brand_id, run_id, item_id, sku, name, content, ai_content, facts_hash, created_by, status, approved_at) values (%L, %L, %L, %L, 'A2', 'x', '{}', '{}', %L, auth.uid(), 'approved', now())$$, :'org_a', :'brand_a', :'run_a', :'item_a2', repeat('f', 64)),
  'cannot insert already approved');
select pg_temp.expect_error(
  format($$insert into public.listing_content (organization_id, brand_id, run_id, item_id, sku, name, content, ai_content, facts_hash, created_by) values (%L, %L, %L, %L, 'A2', 'x', '{}', '{}', %L, '00000000-0000-0000-0000-0000000000b2')$$, :'org_a', :'brand_a', :'run_a', :'item_a2', repeat('f', 64)),
  'created_by spoofing');
select pg_temp.expect_error(
  format($$insert into public.listing_content (organization_id, brand_id, run_id, item_id, sku, name, content, ai_content, facts_hash, created_by) values (%L, %L, %L, %L, 'A2', 'x', '[]', '{}', %L, auth.uid())$$, :'org_a', :'brand_a', :'run_a', :'item_a2', repeat('f', 64)),
  'content must be an object');
select pg_temp.expect_error(format($$update public.listing_content set status = 'approved' where id = %L$$, :'listing_a'), 'approval needs a date');

update public.listing_content set content = '{"amazon_title": "y"}', edited = true, status = 'approved', approved_by = auth.uid(), approved_at = now() where id = :'listing_a';
select pg_temp.expect_count($$select * from public.listing_content where status = 'approved'$$, 1, 'staff can edit and approve');
select pg_temp.expect_error(format($$update public.listing_content set sku = 'Z' where id = %L$$, :'listing_a'), 'SKU is read-only');
select pg_temp.expect_error(format($$update public.listing_content set organization_id = organization_id where id = %L$$, :'listing_a'), 'tenant is read-only');

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000c2', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select public.create_organization('LC Org B') as org_b \gset
select pg_temp.expect_count('select * from public.listing_content', 0, 'B cannot see A listings');
select pg_temp.expect_error(
  format($$insert into public.listing_content (organization_id, brand_id, run_id, item_id, sku, name, content, ai_content, facts_hash, created_by) values (%L, %L, %L, %L, 'A2', 'x', '{}', '{}', %L, auth.uid())$$, :'org_b', :'brand_a', :'run_a', :'item_a2', repeat('f', 64)),
  'B cannot attach a listing to A item');
update public.listing_content set content = '{"hijacked": true}';
delete from public.listing_content;
reset role;
select pg_temp.expect_count($$select * from public.listing_content where content ? 'hijacked'$$, 0, 'B update had no effect');
select pg_temp.expect_count('select * from public.listing_content', 1, 'B delete had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select pg_temp.expect_count('select * from public.listing_content', 1, 'viewer reads A listings');
update public.listing_content set status = 'draft', approved_at = null;
delete from public.listing_content;
reset role;
select pg_temp.expect_count($$select * from public.listing_content where status = 'approved'$$, 1, 'viewer changes had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.listing_content', 'anon cannot read listings');
reset role;

-- ---------------------------------------------------------------- run delete cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a2';
delete from public.product_intelligence_runs where id = :'run_a';
select pg_temp.expect_count('select * from public.listing_content', 0, 'listings removed with their analysis');
reset role;

\echo 'ALL LISTING CONTENT RLS TESTS PASSED'
