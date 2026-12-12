-- RLS tests for missing-detail requests: staff ask the brand, the brand's
-- client_admin answers, nobody else can.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

-- f1 agency owner, f2 client_admin of brand 1, f3 viewer of brand 1,
-- f4 client_admin of brand 2.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-00000000ab01', 'owner@gaps.test', now()),
  ('00000000-0000-0000-0000-00000000ab02', 'admin@one.test', now()),
  ('00000000-0000-0000-0000-00000000ab03', 'viewer@one.test', now()),
  ('00000000-0000-0000-0000-00000000ab04', 'admin@two.test', now());

create or replace function pg_temp.expect_error(stmt text, label text)
returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    raise notice 'PASS (blocked): % -> %', label, sqlerrm;
    return;
  end;
  raise exception 'FAIL: expected an error for: %', label;
end $$;
grant execute on function pg_temp.expect_error(text, text)
  to anon, authenticated;

create or replace function pg_temp.expect_count(
  stmt text, expected bigint, label text
) returns void language plpgsql as $$
declare n bigint;
begin
  execute 'select count(*) from (' || stmt || ') s' into n;
  if n <> expected then
    raise exception 'FAIL: % expected % rows, got %', label, expected, n;
  end if;
  raise notice 'PASS: % (% rows)', label, n;
end $$;
grant execute on function pg_temp.expect_count(text, bigint, text)
  to anon, authenticated;

-- ---------------------------------------------------------------- staff
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ab01';
select public.create_organization('Gaps Agency') as org \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org', 'One', 'Beauty', auth.uid()) returning id as b1 \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org', 'Two', 'Food', auth.uid()) returning id as b2 \gset
insert into public.brand_invites
  (organization_id, brand_id, email, role, invited_by) values
  (:'org', :'b1', 'admin@one.test', 'client_admin', auth.uid()),
  (:'org', :'b1', 'viewer@one.test', 'client_viewer', auth.uid()),
  (:'org', :'b2', 'admin@two.test', 'client_admin', auth.uid());

insert into public.client_requests
  (organization_id, brand_id, title, details, category, raised_by,
   created_by)
values (:'org', :'b1', 'Missing details for 2 SKUs', 'GL-1: ingredients',
  'listing', 'elevanx', auth.uid())
returning id as r1 \gset
select pg_temp.expect_error(format(
  $$insert into public.client_requests (organization_id, brand_id, title,
  raised_by, client_answer, created_by) values (%L, %L, 'Fake answer',
  'elevanx', 'yes', auth.uid())$$, :'org', :'b1'),
  'staff cannot pre-fill the client answer');
select pg_temp.expect_error(format(
  $$insert into public.client_requests (organization_id, brand_id, title,
  created_by) values (%L, %L, 'Posing as client', auth.uid())$$,
  :'org', :'b1'),
  'staff requests must be marked as raised by ElevanX');
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ab02';
select public.accept_brand_invites();
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ab03';
select public.accept_brand_invites();
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ab04';
select public.accept_brand_invites();
reset role;

-- ---------------------------------------------------------------- clients
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ab04';
select pg_temp.expect_count('select * from public.client_requests', 0,
  'other brand cannot see the request');
select pg_temp.expect_error(format(
  $$select public.answer_client_request(%L, 'Hacked')$$, :'r1'),
  'other brand cannot answer');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ab03';
select pg_temp.expect_error(format(
  $$select public.answer_client_request(%L, 'Viewer answer')$$, :'r1'),
  'viewer cannot answer');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ab02';
select pg_temp.expect_count('select * from public.client_requests', 1,
  'brand client sees the ElevanX request');
select pg_temp.expect_error(format(
  $$insert into public.client_requests (organization_id, brand_id, title,
  raised_by, created_by) values (%L, %L, 'Pose as ElevanX', 'elevanx',
  auth.uid())$$, :'org', :'b1'),
  'client cannot pose as ElevanX');
select pg_temp.expect_error(format(
  $$select public.answer_client_request(%L, ' ')$$, :'r1'),
  'empty answer is refused');
select public.answer_client_request(:'r1', 'GL-1: aloe vera, glycerin');
select pg_temp.expect_count(
  $$select * from public.client_requests where status = 'in_progress'
    and client_answer like 'GL-1:%' and answered_at is not null$$, 1,
  'answer saved and request moved to in progress');
select pg_temp.expect_error(
  $$update public.client_requests set client_answer = 'tampered'$$,
  'client cannot edit the answer directly');
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ab01';
update public.client_requests set status = 'done', resolved_at = now()
  where id = :'r1';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ab02';
select pg_temp.expect_error(format(
  $$select public.answer_client_request(%L, 'Late answer')$$, :'r1'),
  'closed request cannot be answered');
reset role;

\echo 'ALL TECH PLAN GAPS RLS TESTS PASSED'
