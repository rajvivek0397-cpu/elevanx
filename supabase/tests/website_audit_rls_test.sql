-- RLS tests for the Website Audit Agent v2: crawl_pages, audit_findings,
-- audit_scores, and the review step that decides what clients can see.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

-- d7 agency owner, d8 client of brand W1, d9 other agency.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000d7', 'owner@audit.test', now()),
  ('00000000-0000-0000-0000-0000000000d8', 'client@lamps.test', now()),
  ('00000000-0000-0000-0000-0000000000d9', 'other@audit.test', now());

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

-- ---------------------------------------------------------------- agency owner
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7';
select public.create_organization('Audit Agency') as org \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org', 'Lamp Co', 'Home', auth.uid()) returning id as w1 \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org', 'Rug Co', 'Home', auth.uid()) returning id as w2 \gset

insert into public.audit_jobs (organization_id, brand_id, website_url, requested_by, status, audit_type)
values (:'org', :'w1', 'https://lamps.test/', auth.uid(), 'queued', 'basic') returning id as j1 \gset
insert into public.audit_jobs (organization_id, brand_id, website_url, requested_by, status, audit_type)
values (:'org', :'w2', 'https://rugs.test/', auth.uid(), 'queued', 'basic') returning id as j2 \gset

select pg_temp.expect_count(format('select * from public.audit_jobs where id = %L and review_status = %L and progress = 0', :'j1', 'pending'), 1, 'new audits start pending at 0%');
update public.audit_jobs set status = 'running', stage = 'crawling', progress = 20 where id = :'j1';
select pg_temp.expect_error(format($$update public.audit_jobs set stage = 'dancing' where id = %L$$, :'j1'), 'stage is checked');
select pg_temp.expect_error(format($$update public.audit_jobs set progress = 120 where id = %L$$, :'j1'), 'progress is 0-100');
select pg_temp.expect_error(format($$update public.audit_jobs set review_status = 'approved' where id = %L$$, :'j1'), 'only a completed audit can be approved');

insert into public.crawl_pages (organization_id, brand_id, audit_id, url, page_type, http_status, response_ms, extracted)
values (:'org', :'w1', :'j1', 'https://lamps.test/', 'home', 200, 640, '{"title": "Lamps"}'),
  (:'org', :'w1', :'j1', 'https://lamps.test/products/a', 'product', 200, 900, null);
select pg_temp.expect_error(format($$insert into public.crawl_pages (organization_id, brand_id, audit_id, url, page_type) values (%L, %L, %L, 'https://lamps.test/x', 'blog')$$, :'org', :'w1', :'j1'), 'page type is checked');
select pg_temp.expect_error(format($$insert into public.crawl_pages (organization_id, brand_id, audit_id, url, page_type) values (%L, %L, %L, 'https://lamps.test/x', 'other')$$, gen_random_uuid(), :'w1', :'j1'), 'crawl page must belong to the audit''s organization');

insert into public.audit_findings (organization_id, brand_id, audit_id, check_id, category, severity, title, evidence, source, confidence, position)
values (:'org', :'w1', :'j1', 'seo_title', 'seo', 'high', 'Missing titles', 'No <title> on /products/a', 'rule', null, 0),
  (:'org', :'w1', :'j1', null, 'product_listing', 'medium', 'No size given', 'On /products/a: "Gentle"', 'ai', 0.8, 1),
  (:'org', :'w1', :'j1', null, 'trust', 'low', 'Wrong claim', 'On /: "x"', 'ai', 0.4, 2);
select pg_temp.expect_error(format($$insert into public.audit_findings (organization_id, brand_id, audit_id, category, severity, title, evidence, source) values (%L, %L, %L, 'seo', 'high', 'x x', 'e', 'guess')$$, :'org', :'w1', :'j1'), 'finding source is checked');
select pg_temp.expect_error(format($$insert into public.audit_findings (organization_id, brand_id, audit_id, category, severity, title, evidence, source, confidence) values (%L, %L, %L, 'seo', 'high', 'x x', 'e', 'ai', 1.5)$$, :'org', :'w1', :'j1'), 'confidence is 0-1');
select pg_temp.expect_error(format($$insert into public.audit_findings (organization_id, brand_id, audit_id, category, severity, title, evidence, source) values (%L, %L, %L, 'seo', 'high', 'x x', 'e', 'rule')$$, :'org', :'w2', :'j1'), 'finding must belong to the audit''s brand');

insert into public.audit_scores (audit_id, organization_id, brand_id, category, weight, score, checks_passed, checks_failed)
values (:'j1', :'org', :'w1', 'seo', 20, 60, 3, 2),
  (:'j1', :'org', :'w1', 'technical', 10, null, 0, 0);
select pg_temp.expect_error(format($$insert into public.audit_scores (audit_id, organization_id, brand_id, category, weight) values (%L, %L, %L, 'seo', 20)$$, :'j1', :'org', :'w1'), 'one score per category');
select pg_temp.expect_error(format($$insert into public.audit_scores (audit_id, organization_id, brand_id, category, weight, score) values (%L, %L, %L, 'trust', 10, 101)$$, :'j1', :'org', :'w1'), 'score is 0-100');

update public.audit_jobs set status = 'completed', stage = 'done', progress = 100, completed_at = now() where id = :'j1';
update public.audit_findings set review_status = 'rejected' where audit_id = :'j1' and title = 'Wrong claim';

insert into public.brand_invites (organization_id, brand_id, email, role, invited_by)
values (:'org', :'w1', 'client@lamps.test', 'client_viewer', auth.uid());
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d8';
select pg_temp.expect_count('select 1 where public.accept_brand_invites() = 1', 1, 'client joins Lamp Co');

-- ---------------------------------------------------------------- client, before approval
select pg_temp.expect_count('select * from public.audit_jobs', 0, 'client cannot see an audit waiting for review');
select pg_temp.expect_count('select * from public.audit_findings', 0, 'or its findings');
select pg_temp.expect_count('select * from public.audit_scores', 0, 'or its scores');
select pg_temp.expect_count('select * from public.crawl_pages', 0, 'crawl pages are agency-only');
reset role;

-- ---------------------------------------------------------------- owner approves
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7';
update public.audit_jobs set review_status = 'approved', reviewed_by = auth.uid(), reviewed_at = now() where id = :'j1';
update public.audit_findings set review_status = 'approved' where audit_id = :'j1' and review_status = 'pending';
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d8';
select pg_temp.expect_count('select * from public.audit_jobs', 1, 'client sees the approved audit');
select pg_temp.expect_count('select * from public.audit_findings', 2, 'client sees approved findings but not the rejected one');
select pg_temp.expect_count('select * from public.audit_scores', 2, 'client sees the scores');
select pg_temp.expect_count('select * from public.crawl_pages', 0, 'crawl pages still agency-only');
update public.audit_findings set title = 'Hacked' where audit_id = :'j1';
select pg_temp.expect_count('select * from public.audit_findings where title = ''Hacked''', 0, 'client cannot edit findings');
update public.audit_jobs set review_status = 'pending' where id = :'j1';
reset role;

-- ---------------------------------------------------------------- other agency
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d9';
select pg_temp.expect_count('select * from public.audit_findings', 0, 'other agency sees no findings');
select pg_temp.expect_count('select * from public.crawl_pages', 0, 'other agency sees no crawl pages');
select pg_temp.expect_count('select * from public.audit_scores', 0, 'other agency sees no scores');
reset role;

-- ---------------------------------------------------------------- owner withdraws, then deletes the brand
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7';
select pg_temp.expect_count(format('select * from public.audit_jobs where id = %L and review_status = %L', :'j1', 'approved'), 1, 'client could not un-approve');
update public.audit_jobs set review_status = 'pending' where id = :'j1';
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d8';
select pg_temp.expect_count('select * from public.audit_findings', 0, 'withdrawn approval hides findings again');
reset role;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d7';
delete from public.brands where id = :'w1';
select pg_temp.expect_count('select * from public.audit_findings', 0, 'findings removed with the brand');
select pg_temp.expect_count('select * from public.crawl_pages', 0, 'crawl pages removed with the brand');
select pg_temp.expect_count('select * from public.audit_scores', 0, 'scores removed with the brand');
reset role;

\echo 'ALL WEBSITE AUDIT RLS TESTS PASSED'
