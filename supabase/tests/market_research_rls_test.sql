-- RLS and constraint tests for the Market Research tables.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a8', 'ra@test.local'),
  ('00000000-0000-0000-0000-0000000000b8', 'rb@test.local'),
  ('00000000-0000-0000-0000-0000000000c8', 'rc@test.local');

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a8';
select public.create_organization('Research Org A') as org_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'Research Brand A', 'Home & Kitchen', auth.uid()) returning id as brand_a \gset

insert into public.market_research_profiles (brand_id, organization_id, focus, target_marketplaces, price_min, price_max, updated_by)
values (:'brand_a', :'org_a', 'lunch boxes', '{amazon,blinkit}', 499, 1499, auth.uid());
select pg_temp.expect_error(format($$insert into public.market_research_profiles (brand_id, organization_id, target_marketplaces, updated_by) values (%L, %L, '{amazon}', auth.uid())$$, :'brand_a', :'org_a'), 'one brief per brand');
update public.market_research_profiles set target_marketplaces = '{amazon,flipkart,myntra}', web_research = false, updated_by = auth.uid(), updated_at = now() where brand_id = :'brand_a';
select pg_temp.expect_error(format($$update public.market_research_profiles set target_marketplaces = '{amazon,ebay}', updated_by = auth.uid() where brand_id = %L$$, :'brand_a'), 'unknown marketplace');
select pg_temp.expect_error(format($$update public.market_research_profiles set target_marketplaces = '{}', updated_by = auth.uid() where brand_id = %L$$, :'brand_a'), 'at least one marketplace');
select pg_temp.expect_error(format($$update public.market_research_profiles set price_min = 2000, updated_by = auth.uid() where brand_id = %L$$, :'brand_a'), 'price range in order');
select pg_temp.expect_error(format($$update public.market_research_profiles set updated_by = '00000000-0000-0000-0000-0000000000b8' where brand_id = %L$$, :'brand_a'), 'brief updated_by spoofing');
select pg_temp.expect_error(format($$update public.market_research_profiles set organization_id = organization_id where brand_id = %L$$, :'brand_a'), 'brief org is read-only');

insert into public.market_research_uploads (organization_id, brand_id, kind, marketplace, file_name, row_count, created_by)
values (:'org_a', :'brand_a', 'competitors', 'amazon', 'blackbox.csv', 1, auth.uid()) returning id as up_a \gset
insert into public.market_research_uploads (organization_id, brand_id, kind, marketplace, file_name, row_count, created_by)
values (:'org_a', :'brand_a', 'keywords', 'amazon', 'terms.csv', 1, auth.uid()) returning id as up_k \gset
select pg_temp.expect_error(format($$insert into public.market_research_uploads (organization_id, brand_id, kind, marketplace, file_name, row_count, created_by) values (%L, %L, 'reviews', 'amazon', 'x', 0, auth.uid())$$, :'org_a', :'brand_a'), 'kind is checked');

insert into public.market_competitor_listings (organization_id, brand_id, upload_id, marketplace, competitor, title, price, mrp, rating, reviews, sales_rank, monthly_units, monthly_revenue, url)
values (:'org_a', :'brand_a', :'up_a', 'amazon', 'Rival', 'Rival box', 799, 1299, 4.2, 1500, 1200, 300, 239700, 'https://www.amazon.in/dp/B0X');
select pg_temp.expect_error(format($$insert into public.market_competitor_listings (organization_id, brand_id, upload_id, marketplace, rating) values (%L, %L, %L, 'amazon', 6)$$, :'org_a', :'brand_a', :'up_a'), 'rating is out of 5');
select pg_temp.expect_error(format($$insert into public.market_competitor_listings (organization_id, brand_id, upload_id, marketplace, url) values (%L, %L, %L, 'amazon', 'javascript:alert(1)')$$, :'org_a', :'brand_a', :'up_a'), 'url must be http(s)');
select pg_temp.expect_error($$update public.market_competitor_listings set price = 1$$, 'listings are not edited');

insert into public.market_keywords (organization_id, brand_id, upload_id, marketplace, keyword, search_volume, competing_products)
values (:'org_a', :'brand_a', :'up_k', 'amazon', 'steel lunch box', 62000, 4100);
select pg_temp.expect_error(format($$insert into public.market_keywords (organization_id, brand_id, upload_id, marketplace, keyword) values (%L, %L, %L, 'amazon', '  ')$$, :'org_a', :'brand_a', :'up_k'), 'keyword cannot be blank');

insert into public.market_research_reports (organization_id, brand_id, report, sources, web_research, inputs_hash, created_by)
values (:'org_a', :'brand_a', '{"headline": "x"}', '[{"id": 1, "title": "t", "url": "https://example.com"}]', true, repeat('a', 64), auth.uid());
select pg_temp.expect_error(format($$insert into public.market_research_reports (organization_id, brand_id, report, sources, web_research, inputs_hash, created_by) values (%L, %L, '{}', '[]', false, %L, auth.uid())$$, :'org_a', :'brand_a', repeat('b', 64)), 'one report per brand');
select pg_temp.expect_error(format($$update public.market_research_reports set sources = '{}' where brand_id = %L$$, :'brand_a'), 'sources must be a list');
update public.market_research_reports set report = '{"headline": "y"}', inputs_hash = repeat('c', 64) where brand_id = :'brand_a';
select pg_temp.expect_error(format($$update public.market_research_reports set brand_id = brand_id where brand_id = %L$$, :'brand_a'), 'report brand is read-only');

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000c8', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b8';
select public.create_organization('Research Org B') as org_b \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_b', 'Research Brand B', 'Home & Kitchen', auth.uid()) returning id as brand_b \gset
select pg_temp.expect_count('select * from public.market_research_profiles', 0, 'B cannot see A briefs');
select pg_temp.expect_count('select * from public.market_research_uploads', 0, 'B cannot see A files');
select pg_temp.expect_count('select * from public.market_competitor_listings', 0, 'B cannot see A listings');
select pg_temp.expect_count('select * from public.market_keywords', 0, 'B cannot see A keywords');
select pg_temp.expect_count('select * from public.market_research_reports', 0, 'B cannot see A reports');
select pg_temp.expect_error(format($$insert into public.market_competitor_listings (organization_id, brand_id, upload_id, marketplace, competitor) values (%L, %L, %L, 'amazon', 'X')$$, :'org_b', :'brand_b', :'up_a'), 'B cannot attach listings to A file');
select pg_temp.expect_error(format($$insert into public.market_research_profiles (brand_id, organization_id, target_marketplaces, updated_by) values (%L, %L, '{amazon}', auth.uid())$$, :'brand_a', :'org_b'), 'B cannot add a brief to A brand');
update public.market_research_profiles set notes = 'hacked', updated_by = auth.uid();
delete from public.market_research_uploads;
delete from public.market_research_reports;
reset role;
select pg_temp.expect_count('select * from public.market_research_profiles where notes is null', 1, 'B brief update had no effect');
select pg_temp.expect_count('select * from public.market_research_uploads', 2, 'B file delete had no effect');
select pg_temp.expect_count('select * from public.market_research_reports', 1, 'B report delete had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c8';
select pg_temp.expect_count('select * from public.market_competitor_listings', 1, 'viewer reads A listings');
select pg_temp.expect_count('select * from public.market_research_reports', 1, 'viewer reads A report');
select pg_temp.expect_error(format($$insert into public.market_research_uploads (organization_id, brand_id, kind, marketplace, file_name, row_count, created_by) values (%L, %L, 'keywords', 'amazon', 'x', 0, auth.uid())$$, :'org_a', :'brand_a'), 'viewer cannot upload');
delete from public.market_research_uploads;
reset role;
select pg_temp.expect_count('select * from public.market_research_uploads', 2, 'viewer delete had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.market_research_profiles', 'anon cannot read briefs');
select pg_temp.expect_error('select * from public.market_competitor_listings', 'anon cannot read listings');
reset role;

-- ---------------------------------------------------------------- cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a8';
delete from public.market_research_uploads where id = :'up_a';
select pg_temp.expect_count('select * from public.market_competitor_listings', 0, 'listings removed with their file');
select pg_temp.expect_count('select * from public.market_keywords', 1, 'other file kept');
delete from public.brands where id = :'brand_a';
select pg_temp.expect_count('select * from public.market_keywords', 0, 'keywords removed with the brand');
select pg_temp.expect_count('select * from public.market_research_profiles', 0, 'brief removed with the brand');
select pg_temp.expect_count('select * from public.market_research_reports', 0, 'report removed with the brand');
reset role;

\echo 'ALL MARKET RESEARCH RLS TESTS PASSED'
