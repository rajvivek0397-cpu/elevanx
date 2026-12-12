-- RLS tests for the client portal: brand-level isolation for client users,
-- invites, documents, requests, approvals, subscriptions and usage logs.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

-- e1 agency owner, e2 client of brand A1, e3 client of brand A2,
-- e4 viewer-client of A1, e5 unconfirmed email, e6 other agency.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000e1', 'owner@agency.test', now()),
  ('00000000-0000-0000-0000-0000000000e2', 'asha@skincare.test', now()),
  ('00000000-0000-0000-0000-0000000000e3', 'ravi@food.test', now()),
  ('00000000-0000-0000-0000-0000000000e4', 'view@skincare.test', now()),
  ('00000000-0000-0000-0000-0000000000e5', 'late@skincare.test', null),
  ('00000000-0000-0000-0000-0000000000e6', 'other@agency.test', now());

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select public.create_organization('Portal Agency') as org \gset
insert into public.brands (organization_id, name, category, notes, created_by)
values (:'org', 'Glow Skincare', 'Beauty', 'Internal: slow payer', auth.uid()) returning id as b1 \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org', 'Tasty Foods', 'Food', auth.uid()) returning id as b2 \gset
insert into public.products (organization_id, brand_id, sku, name, mrp, selling_price, created_by) values
  (:'org', :'b1', 'GL-1', 'Serum', 500, 450, auth.uid()),
  (:'org', :'b1', 'GL-2', 'Cream', 400, 380, auth.uid()),
  (:'org', :'b2', 'TF-1', 'Chips', 50, 45, auth.uid());

insert into public.brand_invites (organization_id, brand_id, email, role, invited_by) values
  (:'org', :'b1', 'asha@skincare.test', 'client_admin', auth.uid()),
  (:'org', :'b2', 'ravi@food.test', 'client_admin', auth.uid()),
  (:'org', :'b1', 'view@skincare.test', 'client_viewer', auth.uid()),
  (:'org', :'b1', 'late@skincare.test', 'client_admin', auth.uid());
select pg_temp.expect_error(format($$insert into public.brand_invites (organization_id, brand_id, email, invited_by) values (%L, %L, 'Not An Email', auth.uid())$$, :'org', :'b1'), 'invite email must be lower-case and valid');
select pg_temp.expect_error(format($$insert into public.brand_invites (organization_id, brand_id, email, invited_by) values (%L, %L, 'asha@skincare.test', auth.uid())$$, :'org', :'b1'), 'one invite per email and brand');

insert into public.approvals (organization_id, brand_id, title, kind, content, requested_by)
values (:'org', :'b1', 'New serum listing', 'listing_content', 'Title: Glow serum', auth.uid()) returning id as ap1 \gset
insert into public.approvals (organization_id, brand_id, title, requested_by)
values (:'org', :'b2', 'Food pricing plan', auth.uid()) returning id as ap2 \gset
select pg_temp.expect_error(format($$insert into public.approvals (organization_id, brand_id, title, status, requested_by) values (%L, %L, 'Sneaky', 'approved', auth.uid())$$, :'org', :'b1'), 'staff cannot create pre-approved items');

insert into public.subscriptions (organization_id, brand_id, plan_name, services, monthly_fee, created_by)
values (:'org', :'b1', 'Growth', '{listings,pricing,reports}', 45000, auth.uid());
select pg_temp.expect_error(format($$insert into public.subscriptions (organization_id, brand_id, plan_name, created_by) values (%L, %L, 'Second', auth.uid())$$, :'org', :'b1'), 'one live plan per brand');
select pg_temp.expect_error(format($$insert into public.subscriptions (organization_id, brand_id, plan_name, services, created_by) values (%L, %L, 'Odd', '{teleport}', auth.uid())$$, :'org', :'b2'), 'services list is checked');

insert into public.usage_logs (organization_id, brand_id, agent, model, input_tokens, output_tokens, cost_usd, user_id)
values (:'org', :'b1', 'pricing', 'claude-opus-5-5', 1000, 500, 0.014, auth.uid());
insert into public.usage_logs (organization_id, agent, model, user_id)
values (:'org', 'sales', 'claude-opus-5-5', auth.uid());
select pg_temp.expect_error(format($$insert into public.usage_logs (organization_id, agent, model, user_id) values (%L, 'x1', 'm1', '00000000-0000-0000-0000-0000000000e2')$$, :'org'), 'usage user spoofing');
reset role;

-- ---------------------------------------------------------------- invites
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e5';
select pg_temp.expect_count('select 1 where public.accept_brand_invites() = 0', 1, 'unconfirmed email claims nothing');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select pg_temp.expect_count('select 1 where public.accept_brand_invites() = 1', 1, 'asha joins Glow');
select pg_temp.expect_count('select 1 where public.accept_brand_invites() = 0', 1, 'accepting twice adds nothing');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select pg_temp.expect_count('select 1 where public.accept_brand_invites() = 1', 1, 'ravi joins Tasty');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e4';
select pg_temp.expect_count('select 1 where public.accept_brand_invites() = 1', 1, 'viewer joins Glow');
reset role;

-- ---------------------------------------------------------------- client of brand 1
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select pg_temp.expect_count('select * from public.client_brands()', 1, 'client sees one brand');
select pg_temp.expect_count('select * from public.brands', 0, 'client cannot read the brands table (internal notes)');
select pg_temp.expect_count('select * from public.organizations', 0, 'client cannot read the agency');
select pg_temp.expect_count('select * from public.organization_members', 0, 'client cannot see agency staff');
select pg_temp.expect_count('select * from public.products', 2, 'client sees only own products');
select pg_temp.expect_count('select * from public.approvals', 1, 'client sees only own approvals');
select pg_temp.expect_count('select * from public.subscriptions', 1, 'client sees own plan');
select pg_temp.expect_count('select * from public.usage_logs', 0, 'client cannot see AI costs');
select pg_temp.expect_count('select * from public.brand_invites', 0, 'client cannot see invites');
select pg_temp.expect_count('select * from public.brand_members', 1, 'client sees only own membership');
select pg_temp.expect_count('select * from public.tasks', 0, 'client cannot see agency tasks');

insert into public.client_requests (organization_id, brand_id, title, details, category, created_by)
values (:'org', :'b1', 'Please update serum price', 'New MRP 549', 'pricing', auth.uid());
select pg_temp.expect_error(format($$insert into public.client_requests (organization_id, brand_id, title, created_by) values (%L, %L, 'Into other brand', auth.uid())$$, :'org', :'b2'), 'client cannot file requests for another brand');
select pg_temp.expect_error(format($$insert into public.client_requests (organization_id, brand_id, title, status, created_by) values (%L, %L, 'Already done', 'done', auth.uid())$$, :'org', :'b1'), 'client cannot create closed requests');
update public.client_requests set status = 'done';

insert into public.uploaded_files (organization_id, brand_id, file_name, storage_path, size_bytes, category, uploaded_side, uploaded_by)
values (:'org', :'b1', 'sku.xlsx', :'b1' || '/a/sku.xlsx', 1200, 'sku_master', 'client', auth.uid());
select pg_temp.expect_error(format($$insert into public.uploaded_files (organization_id, brand_id, file_name, storage_path, size_bytes, uploaded_side, uploaded_by) values (%L, %L, 'x', %L, 1, 'client', auth.uid())$$, :'org', :'b1', :'b2' || '/x'), 'file path must be inside the brand folder');
select pg_temp.expect_error(format($$insert into public.uploaded_files (organization_id, brand_id, file_name, storage_path, size_bytes, uploaded_side, uploaded_by) values (%L, %L, 'x', %L, 1, 'agency', auth.uid())$$, :'org', :'b1', :'b1' || '/y'), 'client cannot pose as agency');

insert into storage.objects (bucket_id, name) values ('client-files', :'b1' || '/a/sku.xlsx');
select pg_temp.expect_error(format($$insert into storage.objects (bucket_id, name) values ('client-files', %L)$$, :'b2' || '/evil.pdf'), 'client cannot upload into another brand folder');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('client-files', 'no-brand/evil.pdf')$$, 'path must start with a brand');
select pg_temp.expect_count('select * from storage.objects', 1, 'client sees own files');
delete from storage.objects;

select pg_temp.expect_error(format($$select public.decide_approval(%L, 'approved', null)$$, :'ap2'), 'client cannot decide another brand approval');
select pg_temp.expect_error(format($$select public.decide_approval(%L, 'changes_requested', '')$$, :'ap1'), 'changes need a comment');
select public.decide_approval(:'ap1', 'approved', 'Looks good');
select pg_temp.expect_error(format($$select public.decide_approval(%L, 'changes_requested', 'Actually no')$$, :'ap1'), 'cannot decide twice');
update public.approvals set status = 'pending';
update public.products set name = 'Hacked';
delete from public.products;
reset role;
select pg_temp.expect_count($$select * from public.client_requests where status = 'open'$$, 1, 'client could not close own request');
select pg_temp.expect_count($$select * from public.approvals where status = 'approved' and client_comment = 'Looks good'$$, 1, 'approval recorded');
select pg_temp.expect_count('select * from storage.objects', 1, 'client could not delete files');
select pg_temp.expect_count($$select * from public.products where name <> 'Hacked'$$, 3, 'client could not edit or delete products');

-- ---------------------------------------------------------------- viewer client of brand 1
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e4';
select pg_temp.expect_count('select * from public.products', 2, 'viewer reads own products');
select pg_temp.expect_error(format($$insert into public.client_requests (organization_id, brand_id, title, created_by) values (%L, %L, 'Viewer ask', auth.uid())$$, :'org', :'b1'), 'viewer cannot send requests');
select pg_temp.expect_error(format($$insert into storage.objects (bucket_id, name) values ('client-files', %L)$$, :'b1' || '/v.pdf'), 'viewer cannot upload');
reset role;

-- ---------------------------------------------------------------- client of brand 2
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e3';
select pg_temp.expect_count('select * from public.products', 1, 'brand 2 client sees only brand 2 products');
select pg_temp.expect_count('select * from public.client_requests', 0, 'brand 2 client cannot see brand 1 requests');
select pg_temp.expect_count('select * from public.uploaded_files', 0, 'brand 2 client cannot see brand 1 files');
select pg_temp.expect_count('select * from storage.objects', 0, 'brand 2 client cannot see brand 1 storage');
select pg_temp.expect_count('select * from public.subscriptions', 0, 'brand 2 client cannot see brand 1 plan');
reset role;

-- ---------------------------------------------------------------- other agency
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e6';
select public.create_organization('Other Agency') as org2 \gset
select pg_temp.expect_count('select * from public.client_requests', 0, 'other agency sees no requests');
select pg_temp.expect_count('select * from public.usage_logs', 0, 'other agency sees no usage');
select pg_temp.expect_count('select * from public.brand_members', 0, 'other agency sees no client users');
select pg_temp.expect_error(format($$insert into public.usage_logs (organization_id, brand_id, agent, model, user_id) values (%L, %L, 'x1', 'm1', auth.uid())$$, :'org2', :'b1'), 'cannot log usage against another agency brand');
reset role;

-- ---------------------------------------------------------------- agency owner again
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
select pg_temp.expect_count('select * from public.client_requests', 1, 'agency sees the request');
update public.client_requests set status = 'done', response = 'Updated on Amazon', resolved_at = now();
select pg_temp.expect_count('select * from public.brand_members', 3, 'agency sees its client users');
select pg_temp.expect_count('select * from storage.objects', 1, 'agency sees brand files');
delete from storage.objects;
delete from public.brand_members where user_id = '00000000-0000-0000-0000-0000000000e2';
reset role;
select pg_temp.expect_count('select * from storage.objects', 0, 'agency deleted the file');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e2';
select pg_temp.expect_count('select * from public.products', 0, 'removed client loses access');
select pg_temp.expect_count('select * from public.client_brands()', 0, 'removed client has no brands');
reset role;

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.approvals', 'anon cannot read approvals');
select pg_temp.expect_error('select * from public.usage_logs', 'anon cannot read usage');
select pg_temp.expect_error('select public.accept_brand_invites()', 'anon cannot accept invites');
reset role;

-- ---------------------------------------------------------------- cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
delete from public.brands where id = :'b1';
select pg_temp.expect_count(format('select * from public.approvals where brand_id = %L', :'b1'), 0, 'approvals removed with the brand');
select pg_temp.expect_count(format('select * from public.brand_members where brand_id = %L', :'b1'), 0, 'client users removed with the brand');
select pg_temp.expect_count('select * from public.usage_logs', 2, 'usage history kept after brand delete');
reset role;

\echo 'ALL CLIENT PORTAL RLS TESTS PASSED'
