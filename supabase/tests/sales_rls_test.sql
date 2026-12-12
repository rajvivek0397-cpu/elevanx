-- RLS and constraint tests for the Sales agent tables.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000aa', 'sa@test.local'),
  ('00000000-0000-0000-0000-0000000000bb', 'sb@test.local'),
  ('00000000-0000-0000-0000-0000000000cc', 'sc@test.local');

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000aa';
select public.create_organization('Sales Org A') as org_a \gset

insert into public.sales_prospects (organization_id, company_name, website_url, source, created_by)
values (:'org_a', 'Shree Steel Udyog', 'https://shreesteel.example.in', 'manual', auth.uid()) returning id as pros_a \gset
insert into public.sales_prospects (organization_id, company_name, source, source_urls, created_by)
values (:'org_a', 'Desi Masala Works', 'ai_research', '["https://example.com/a"]', auth.uid());
select pg_temp.expect_error(format($$insert into public.sales_prospects (organization_id, company_name, created_by) values (%L, ' shree steel udyog ', auth.uid())$$, :'org_a'), 'same name twice');
select pg_temp.expect_error(format($$insert into public.sales_prospects (organization_id, company_name, website_url, created_by) values (%L, 'Bad Site', 'javascript:alert(1)', auth.uid())$$, :'org_a'), 'website must be http(s)');
select pg_temp.expect_error(format($$insert into public.sales_prospects (organization_id, company_name, stage, created_by) values (%L, 'Bad Stage', 'maybe', auth.uid())$$, :'org_a'), 'stage is checked');
select pg_temp.expect_error(format($$insert into public.sales_prospects (organization_id, company_name, created_by) values (%L, 'Spoof', '00000000-0000-0000-0000-0000000000bb')$$, :'org_a'), 'created_by spoofing');
update public.sales_prospects set stage = 'contacted', next_follow_up_on = '2026-12-15', presence = '{"verdict": "not_selling_online"}', audit_status = 'completed', audit_score = 42 where id = :'pros_a';
select pg_temp.expect_error(format($$update public.sales_prospects set source = 'import' where id = %L$$, :'pros_a'), 'source is read-only');
select pg_temp.expect_error(format($$update public.sales_prospects set audit_score = 101 where id = %L$$, :'pros_a'), 'score is 0-100');
select pg_temp.expect_error(format($$update public.sales_prospects set organization_id = gen_random_uuid() where id = %L$$, :'pros_a'), 'tenant is read-only');

insert into public.sales_emails (organization_id, prospect_id, step, subject, body, created_by)
values (:'org_a', :'pros_a', 1, 'Hello', 'Body', auth.uid()) returning id as email_a \gset
insert into public.sales_emails (organization_id, prospect_id, step, subject, body, wait_days, created_by)
values (:'org_a', :'pros_a', 2, 'Following up', 'Body 2', 3, auth.uid());
select pg_temp.expect_error(format($$insert into public.sales_emails (organization_id, prospect_id, step, subject, body, created_by) values (%L, %L, 1, 'Again', 'x', auth.uid())$$, :'org_a', :'pros_a'), 'one email per step');
select pg_temp.expect_error(format($$insert into public.sales_emails (organization_id, prospect_id, step, subject, body, created_by) values (%L, %L, 3, 'x', 'x', auth.uid())$$, gen_random_uuid(), :'pros_a'), 'email tenant must match the prospect');
update public.sales_emails set status = 'sent', sent_on = '2026-12-12' where id = :'email_a';
select pg_temp.expect_error(format($$update public.sales_emails set status = 'bounced' where id = %L$$, :'email_a'), 'email status is checked');
select pg_temp.expect_error(format($$update public.sales_emails set step = 4 where id = %L$$, :'email_a'), 'step is read-only');

insert into public.sales_activities (organization_id, prospect_id, kind, summary, created_by)
values (:'org_a', :'pros_a', 'note', 'Met at the fair', auth.uid());
select pg_temp.expect_error(format($$update public.sales_activities set summary = 'changed' where prospect_id = %L$$, :'pros_a'), 'history cannot be changed');
select pg_temp.expect_error(format($$delete from public.sales_activities where prospect_id = %L$$, :'pros_a'), 'history cannot be deleted');
select pg_temp.expect_error(format($$insert into public.sales_activities (organization_id, prospect_id, kind, summary, created_by) values (%L, %L, 'tweet', 'x', auth.uid())$$, :'org_a', :'pros_a'), 'activity kind is checked');

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000cc', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000bb';
select public.create_organization('Sales Org B') as org_b \gset
select pg_temp.expect_count('select * from public.sales_prospects', 0, 'B cannot see A prospects');
select pg_temp.expect_count('select * from public.sales_emails', 0, 'B cannot see A emails');
select pg_temp.expect_count('select * from public.sales_activities', 0, 'B cannot see A history');
select pg_temp.expect_error(format($$insert into public.sales_prospects (organization_id, company_name, created_by) values (%L, 'Sneaky', auth.uid())$$, :'org_a'), 'B cannot add to A');
select pg_temp.expect_error(format($$insert into public.sales_emails (organization_id, prospect_id, step, subject, body, created_by) values (%L, %L, 5, 'x', 'x', auth.uid())$$, :'org_b', :'pros_a'), 'B cannot attach emails to A prospect');
-- Same name is fine in another organization.
insert into public.sales_prospects (organization_id, company_name, created_by) values (:'org_b', 'Shree Steel Udyog', auth.uid());
update public.sales_prospects set stage = 'lost' where organization_id = :'org_a';
delete from public.sales_prospects where organization_id = :'org_a';
reset role;
select pg_temp.expect_count(format($$select * from public.sales_prospects where organization_id = %L and stage <> 'lost'$$, :'org_a'), 2, 'B changes had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000cc';
select pg_temp.expect_count(format($$select * from public.sales_prospects where organization_id = %L$$, :'org_a'), 2, 'viewer reads A prospects');
select pg_temp.expect_error(format($$insert into public.sales_activities (organization_id, prospect_id, kind, summary, created_by) values (%L, %L, 'note', 'x', auth.uid())$$, :'org_a', :'pros_a'), 'viewer cannot log');
update public.sales_prospects set stage = 'won';
reset role;
select pg_temp.expect_count($$select * from public.sales_prospects where stage = 'won'$$, 0, 'viewer update had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.sales_prospects', 'anon cannot read prospects');
select pg_temp.expect_error('select * from public.sales_emails', 'anon cannot read emails');
reset role;

-- ---------------------------------------------------------------- cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000aa';
delete from public.sales_prospects where id = :'pros_a';
select pg_temp.expect_count(format($$select * from public.sales_emails where prospect_id = %L$$, :'pros_a'), 0, 'emails removed with the prospect');
select pg_temp.expect_count(format($$select * from public.sales_activities where prospect_id = %L$$, :'pros_a'), 0, 'history removed with the prospect');
reset role;

\echo 'ALL SALES RLS TESTS PASSED'
