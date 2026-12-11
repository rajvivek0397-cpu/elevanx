-- RLS and constraint tests for the Ads & Performance tables.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a5', 'aa@test.local'),
  ('00000000-0000-0000-0000-0000000000b5', 'ab@test.local'),
  ('00000000-0000-0000-0000-0000000000c5', 'ac@test.local');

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
select public.create_organization('Ads Org A') as org_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'Ads Brand A', 'Home & Kitchen', auth.uid()) returning id as brand_a \gset

insert into public.ads_settings (brand_id, organization_id, settings, updated_by) values (:'brand_a', :'org_a', '{"targetAcosPct": 30}', auth.uid());
update public.ads_settings set settings = '{"targetAcosPct": 25}' where brand_id = :'brand_a';
select pg_temp.expect_error(format($$insert into public.ads_settings (brand_id, organization_id, settings) values (%L, %L, '{}')$$, :'brand_a', :'org_a'), 'one settings row per brand');
select pg_temp.expect_error(format($$update public.ads_settings set brand_id = brand_id where brand_id = %L$$, :'brand_a'), 'settings brand is read-only');

insert into public.ads_uploads (organization_id, brand_id, marketplace, report_type, file_name, row_count, period_start, period_end, spend, sales, created_by)
values (:'org_a', :'brand_a', 'amazon', 'search_term', 'st.csv', 1, '2026-11-01', '2026-11-30', 300, 1598, auth.uid()) returning id as up_st \gset
insert into public.ads_uploads (organization_id, brand_id, marketplace, report_type, file_name, row_count, created_by)
values (:'org_a', :'brand_a', 'flipkart', 'total_sales', 'sales.csv', 1, auth.uid()) returning id as up_tot \gset
select pg_temp.expect_error(format($$insert into public.ads_uploads (organization_id, brand_id, marketplace, report_type, file_name, row_count, created_by) values (%L, %L, 'meesho', 'campaign', 'x', 0, auth.uid())$$, :'org_a', :'brand_a'), 'unknown marketplace');
select pg_temp.expect_error(format($$insert into public.ads_uploads (organization_id, brand_id, marketplace, report_type, file_name, row_count, created_by) values (%L, %L, 'amazon', 'display', 'x', 0, auth.uid())$$, :'org_a', :'brand_a'), 'unknown report type');
select pg_temp.expect_error(format($$insert into public.ads_uploads (organization_id, brand_id, marketplace, report_type, file_name, row_count, period_start, period_end, created_by) values (%L, %L, 'amazon', 'campaign', 'x', 0, '2026-12-10', '2026-12-01', auth.uid())$$, :'org_a', :'brand_a'), 'period must run forwards');
select pg_temp.expect_error(format($$insert into public.ads_uploads (organization_id, brand_id, marketplace, report_type, file_name, row_count, created_by) values (%L, %L, 'amazon', 'campaign', 'x', 0, '00000000-0000-0000-0000-0000000000b5')$$, :'org_a', :'brand_a'), 'upload created_by spoofing');
select pg_temp.expect_error(format($$update public.ads_uploads set file_name = 'y' where id = %L$$, :'up_st'), 'uploads are not edited');

insert into public.ads_lines (organization_id, brand_id, upload_id, marketplace, report_type, campaign, search_term, impressions, clicks, spend, orders, sales)
values (:'org_a', :'brand_a', :'up_st', 'amazon', 'search_term', 'SN Auto', 'steel lunch box', 2000, 40, 300, 2, 1598);
insert into public.ads_lines (organization_id, brand_id, upload_id, marketplace, report_type, sku, sales, orders)
values (:'org_a', :'brand_a', :'up_tot', 'flipkart', 'total_sales', 'SN-1', 20000, 27);
select pg_temp.expect_error(format($$insert into public.ads_lines (organization_id, brand_id, upload_id, marketplace, report_type, sku) values (%L, %L, %L, 'amazon', 'product', 'sn-2')$$, :'org_a', :'brand_a', :'up_st'), 'SKU must be upper-case');
select pg_temp.expect_error(format($$insert into public.ads_lines (organization_id, brand_id, upload_id, marketplace, report_type, spend) values (%L, %L, %L, 'amazon', 'campaign', -1)$$, :'org_a', :'brand_a', :'up_st'), 'spend cannot be negative');
select pg_temp.expect_error($$update public.ads_lines set spend = 1$$, 'lines are not edited');

insert into public.ads_reports (organization_id, brand_id, report, inputs_hash, created_by)
values (:'org_a', :'brand_a', '{"headline": "x"}', repeat('a', 64), auth.uid());
select pg_temp.expect_error(format($$insert into public.ads_reports (organization_id, brand_id, report, inputs_hash, created_by) values (%L, %L, '{}', %L, auth.uid())$$, :'org_a', :'brand_a', repeat('b', 64)), 'one report per brand');
update public.ads_reports set report = '{"headline": "y"}', inputs_hash = repeat('c', 64) where brand_id = :'brand_a';
select pg_temp.expect_error(format($$update public.ads_reports set brand_id = brand_id where brand_id = %L$$, :'brand_a'), 'report brand is read-only');

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000c5', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b5';
select public.create_organization('Ads Org B') as org_b \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_b', 'Ads Brand B', 'Home & Kitchen', auth.uid()) returning id as brand_b \gset
insert into public.ads_uploads (organization_id, brand_id, marketplace, report_type, file_name, row_count, created_by)
values (:'org_b', :'brand_b', 'amazon', 'campaign', 'c.csv', 0, auth.uid()) returning id as up_b \gset
select pg_temp.expect_count('select * from public.ads_settings', 0, 'B cannot see A settings');
select pg_temp.expect_count('select * from public.ads_uploads', 1, 'B sees only its own uploads');
select pg_temp.expect_count('select * from public.ads_lines', 0, 'B cannot see A lines');
select pg_temp.expect_count('select * from public.ads_reports', 0, 'B cannot see A reports');
select pg_temp.expect_error(format($$insert into public.ads_lines (organization_id, brand_id, upload_id, marketplace, report_type, campaign) values (%L, %L, %L, 'amazon', 'campaign', 'X')$$, :'org_b', :'brand_a', :'up_b'), 'B cannot add lines to A brand');
select pg_temp.expect_error(format($$insert into public.ads_lines (organization_id, brand_id, upload_id, marketplace, report_type, campaign) values (%L, %L, %L, 'amazon', 'campaign', 'X')$$, :'org_b', :'brand_b', :'up_st'), 'B cannot attach lines to A upload');
select pg_temp.expect_error(format($$insert into public.ads_lines (organization_id, brand_id, upload_id, marketplace, report_type, campaign) values (%L, %L, %L, 'amazon', 'campaign', 'X')$$, :'org_a', :'brand_a', :'up_st'), 'B cannot write into A org');
update public.ads_settings set settings = '{}';
delete from public.ads_lines;
delete from public.ads_uploads where organization_id = :'org_a';
delete from public.ads_reports;
reset role;
select pg_temp.expect_count($$select * from public.ads_settings where settings ->> 'targetAcosPct' = '25'$$, 1, 'B update had no effect');
select pg_temp.expect_count('select * from public.ads_lines', 2, 'B line delete had no effect');
select pg_temp.expect_count('select * from public.ads_reports', 1, 'B report delete had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c5';
select pg_temp.expect_count('select * from public.ads_lines', 2, 'viewer reads A lines');
select pg_temp.expect_error(format($$insert into public.ads_uploads (organization_id, brand_id, marketplace, report_type, file_name, row_count, created_by) values (%L, %L, 'amazon', 'campaign', 'x', 0, auth.uid())$$, :'org_a', :'brand_a'), 'viewer cannot upload');
delete from public.ads_uploads;
reset role;
select pg_temp.expect_count('select * from public.ads_uploads where organization_id = ' || quote_literal(:'org_a'), 2, 'viewer delete had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.ads_lines', 'anon cannot read ad lines');
select pg_temp.expect_error('select * from public.ads_reports', 'anon cannot read ad reports');
reset role;

-- ---------------------------------------------------------------- cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a5';
delete from public.ads_uploads where id = :'up_st';
select pg_temp.expect_count('select * from public.ads_lines', 1, 'lines removed with their upload');
delete from public.brands where id = :'brand_a';
select pg_temp.expect_count('select * from public.ads_lines', 0, 'lines removed with the brand');
select pg_temp.expect_count('select * from public.ads_reports', 0, 'report removed with the brand');
select pg_temp.expect_count('select * from public.ads_settings', 0, 'settings removed with the brand');
reset role;

\echo 'ALL ADS RLS TESTS PASSED'
