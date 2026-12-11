-- RLS and constraint tests for the ElevanX foundation schema.
-- Run on a scratch database after the migration (see scripts/test-db.sh).
-- Any failed assertion raises an exception and stops the script.
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local'),
  ('00000000-0000-0000-0000-00000000000c', 'c@test.local');

-- Helper that asserts a statement fails.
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

-- ---------------------------------------------------------------- user A
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';

select public.create_organization('ElevanX Ops') as org_a \gset
select pg_temp.expect_count('select * from public.organizations', 1, 'A sees own org');
select pg_temp.expect_error($$select public.create_organization(' ')$$, 'org name too short');

insert into public.brands (organization_id, name, website_url, category, country, created_by)
values (:'org_a', 'Test Brand One', 'https://example.com', 'Beauty & Personal Care', 'IN', auth.uid())
returning id as brand_a \gset

select pg_temp.expect_error(
  format($$insert into public.brands (organization_id, name, category, created_by) values (%L, ' test brand one ', 'Other', auth.uid())$$, :'org_a'),
  'duplicate brand name in org (case/space-insensitive)');

select pg_temp.expect_error(
  format($$insert into public.brands (organization_id, name, website_url, category, created_by) values (%L, 'Bad URL', 'javascript:alert(1)', 'Other', auth.uid())$$, :'org_a'),
  'non-http website url');

select pg_temp.expect_error(
  format($$insert into public.brands (organization_id, name, category, created_by) values (%L, 'Spoofed', 'Other', '00000000-0000-0000-0000-00000000000b')$$, :'org_a'),
  'brand created_by spoofing');

insert into public.products (organization_id, brand_id, sku, name, category, mrp, selling_price, created_by)
values (:'org_a', :'brand_a', 'SKU-001', 'Test product', 'Serums', 999, 799, auth.uid());

select pg_temp.expect_error(
  format($$insert into public.products (organization_id, brand_id, sku, name, mrp, selling_price, created_by) values (%L, %L, ' sku-001 ', 'Dup', 10, 5, auth.uid())$$, :'org_a', :'brand_a'),
  'duplicate SKU within brand (case/space-insensitive)');

select pg_temp.expect_error(
  format($$insert into public.products (organization_id, brand_id, sku, name, mrp, selling_price, created_by) values (%L, %L, 'SKU-002', 'Over MRP', 100, 150, auth.uid())$$, :'org_a', :'brand_a'),
  'selling price above MRP');

select pg_temp.expect_count('select * from public.list_product_categories()', 1, 'A product categories');

insert into public.audit_jobs (organization_id, brand_id, website_url, requested_by)
values (:'org_a', :'brand_a', 'https://example.com', auth.uid());

select pg_temp.expect_error(
  format($$insert into public.audit_jobs (organization_id, brand_id, website_url, requested_by, status) values (%L, %L, 'https://example.com', auth.uid(), 'completed')$$, :'org_a', :'brand_a'),
  'audit job cannot be created as completed');

-- Audit results: only a completed job may carry a report, scores stay in range.
select pg_temp.expect_error(
  $$update public.audit_jobs set report = '{"summary": "x"}'::jsonb$$,
  'report cannot be stored on a queued job');
select pg_temp.expect_error(
  $$update public.audit_jobs set status = 'completed', overall_score = 140, report = '{}'::jsonb$$,
  'overall score must be 0-100');
select pg_temp.expect_error(
  $$update public.audit_jobs set audit_type = 'premium'$$,
  'audit type must be basic, advanced or launch');
select pg_temp.expect_error(
  format($$insert into public.audit_jobs (organization_id, brand_id, requested_by, audit_type) values (%L, %L, auth.uid(), 'basic')$$, :'org_a', :'brand_a'),
  'website audits need a website');
update public.audit_jobs set status = 'completed', overall_score = 64, report = '{"summary": "ok"}'::jsonb, completed_at = now();
select pg_temp.expect_count('select * from public.audit_jobs where overall_score = 64', 1, 'A stores a completed report');
insert into public.audit_jobs (organization_id, brand_id, requested_by, audit_type, launch_inputs)
values (:'org_a', :'brand_a', auth.uid(), 'launch', '{"gst": "registered"}');
select pg_temp.expect_count($$select * from public.audit_jobs where audit_type = 'launch' and website_url is null$$, 1, 'launch audit without a website');

insert into public.tasks (organization_id, brand_id, title, created_by)
values (:'org_a', :'brand_a', 'Collect catalogue CSV', auth.uid());

insert into public.activity_log (organization_id, actor_id, entity_type, entity_id, action, summary)
values (:'org_a', auth.uid(), 'brand', :'brand_a', 'created', 'Added brand Test Brand One');

select pg_temp.expect_error(
  format($$insert into public.activity_log (organization_id, actor_id, entity_type, action, summary) values (%L, '00000000-0000-0000-0000-00000000000b', 'brand', 'created', 'spoof')$$, :'org_a'),
  'activity actor spoofing');

select pg_temp.expect_error('update public.activity_log set summary = ''changed''', 'activity log is append-only (no update grant)');
select pg_temp.expect_error('delete from public.activity_log', 'activity log is append-only (no delete grant)');
select pg_temp.expect_error(
  format($$insert into public.organization_members (organization_id, user_id, role) values (%L, '00000000-0000-0000-0000-00000000000b', 'owner')$$, :'org_a'),
  'members cannot be added directly');

reset role;

-- User C joins org A as a read-only viewer (done by the database owner here).
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-00000000000c', 'viewer');

-- ---------------------------------------------------------------- user B
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';

select public.create_organization('Another Agency') as org_b \gset

select pg_temp.expect_count('select * from public.organizations', 1, 'B sees only own org');
select pg_temp.expect_count('select * from public.brands', 0, 'B cannot see A brands');
select pg_temp.expect_count('select * from public.products', 0, 'B cannot see A products');
select pg_temp.expect_count('select * from public.audit_jobs', 0, 'B cannot see A audits or their reports');
select pg_temp.expect_count('select * from public.tasks', 0, 'B cannot see A tasks');
select pg_temp.expect_count('select * from public.activity_log', 0, 'B cannot see A activity');
select pg_temp.expect_count('select * from public.organization_members', 1, 'B sees only own membership');
select pg_temp.expect_count('select * from public.list_product_categories()', 0, 'B sees no A categories');

select pg_temp.expect_error(
  format($$insert into public.brands (organization_id, name, category, created_by) values (%L, 'Intruder', 'Other', auth.uid())$$, :'org_a'),
  'B cannot insert brand into org A');

insert into public.brands (organization_id, name, category, created_by)
values (:'org_b', 'B Brand', 'Other', auth.uid()) returning id as brand_b \gset

select pg_temp.expect_error(
  format($$insert into public.products (organization_id, brand_id, sku, name, mrp, selling_price, created_by) values (%L, %L, 'X1', 'Cross tenant', 10, 5, auth.uid())$$, :'org_b', :'brand_a'),
  'B cannot attach a product to A brand');

update public.brands set name = 'Hijacked' where id = :'brand_a';
select pg_temp.expect_error(
  format($$update public.brands set organization_id = %L where id = %L$$, :'org_a', :'brand_b'),
  'B cannot move own brand into org A');

reset role;
select pg_temp.expect_count($$select * from public.brands where name = 'Test Brand One'$$, 1, 'A brand untouched by B update');

-- ---------------------------------------------------------------- user C (viewer)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';

select pg_temp.expect_count('select * from public.brands', 1, 'viewer reads org A brands');
select pg_temp.expect_error(
  format($$insert into public.brands (organization_id, name, category, created_by) values (%L, 'Viewer Brand', 'Other', auth.uid())$$, :'org_a'),
  'viewer cannot insert brands');
update public.brands set name = 'Viewer edit';
reset role;
select pg_temp.expect_count($$select * from public.brands where name = 'Viewer edit'$$, 0, 'viewer update had no effect');

-- ---------------------------------------------------------------- brand delete
-- B (another org) and C (viewer) cannot delete A's brand.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
delete from public.brands where id = :'brand_a';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
delete from public.brands where id = :'brand_a';
reset role;
select pg_temp.expect_count($$select * from public.brands where name = 'Test Brand One'$$, 1, 'B and viewer could not delete A brand');

-- A (owner) deletes the brand; its products, audits and tasks go with it.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
delete from public.brands where id = :'brand_a';
select pg_temp.expect_count('select * from public.brands', 0, 'owner deleted A brand');
select pg_temp.expect_count('select * from public.products', 0, 'A brand products removed with it');
select pg_temp.expect_count('select * from public.audit_jobs', 0, 'A brand audits removed with it');
select pg_temp.expect_count('select * from public.tasks', 0, 'A brand tasks removed with it');
reset role;
select pg_temp.expect_count(format($$select * from public.brands where id = %L$$, :'brand_b'), 1, 'B brand untouched by A delete');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.brands', 'anon cannot read brands');
select pg_temp.expect_error('select * from public.organizations', 'anon cannot read organizations');
select pg_temp.expect_error($$select public.create_organization('Anon Org')$$, 'anon cannot create organizations');
reset role;

-- ---------------------------------------------------------------- RLS is on everywhere
select pg_temp.expect_count(
  $$select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity$$,
  0, 'every public table has RLS enabled');

\echo 'ALL RLS TESTS PASSED'
