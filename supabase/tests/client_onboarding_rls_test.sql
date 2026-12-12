-- RLS and constraint tests for the Client Onboarding tables.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'oa@test.local'),
  ('00000000-0000-0000-0000-0000000000d2', 'ob@test.local'),
  ('00000000-0000-0000-0000-0000000000d3', 'oc@test.local');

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
select public.create_organization('Onboarding Org A') as org_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'Onboarding Brand A', 'Home & Kitchen', auth.uid()) returning id as brand_a \gset

insert into public.client_onboarding_profiles (brand_id, organization_id, legal_name, business_type, gstin, contacts, not_needed, updated_by)
values (:'brand_a', :'org_a', 'Steelnest Homeware Pvt Ltd', 'manufacturer', '27AAPFU0939F1ZV', '[{"role": "Accounts", "name": "Asha"}]', '{reports}', auth.uid());
select pg_temp.expect_error(format($$insert into public.client_onboarding_profiles (brand_id, organization_id, updated_by) values (%L, %L, auth.uid())$$, :'brand_a', :'org_a'), 'one profile per brand');
select pg_temp.expect_error(format($$update public.client_onboarding_profiles set gstin = 'NOT-A-GSTIN' where brand_id = %L$$, :'brand_a'), 'gstin format is checked');
select pg_temp.expect_error(format($$update public.client_onboarding_profiles set not_needed = '{company}' where brand_id = %L$$, :'brand_a'), 'company details cannot be skipped');
select pg_temp.expect_error(format($$update public.client_onboarding_profiles set contacts = '{}' where brand_id = %L$$, :'brand_a'), 'contacts must be an array');
select pg_temp.expect_error(format($$update public.client_onboarding_profiles set organization_id = %L where brand_id = %L$$, :'org_a', :'brand_a'), 'organization is read-only');
update public.client_onboarding_profiles set brand_story = 'Family steel makers', client_request = '{"headline": "x"}', request_inputs_hash = repeat('a', 64), workspace_created_at = now() where brand_id = :'brand_a';

insert into public.brand_marketplace_accounts (organization_id, brand_id, marketplace, status, seller_id, contact_name, team_access, created_by)
values (:'org_a', :'brand_a', 'amazon', 'live', 'A1B2C3D4E5', 'Ravi', 'granted', auth.uid()) returning id as acc_a \gset
select pg_temp.expect_error(format($$insert into public.brand_marketplace_accounts (organization_id, brand_id, marketplace, created_by) values (%L, %L, 'amazon', auth.uid())$$, :'org_a', :'brand_a'), 'one account per marketplace');
select pg_temp.expect_error(format($$insert into public.brand_marketplace_accounts (organization_id, brand_id, marketplace, created_by) values (%L, %L, 'ebay', auth.uid())$$, :'org_a', :'brand_a'), 'marketplace list is checked');
select pg_temp.expect_error(format($$update public.brand_marketplace_accounts set notes = 'Password: hunter2' where id = %L$$, :'acc_a'), 'notes refuse passwords');
select pg_temp.expect_error(format($$update public.brand_marketplace_accounts set notes = 'otp is 1234' where id = %L$$, :'acc_a'), 'notes refuse OTPs');
select pg_temp.expect_error(format($$update public.brand_marketplace_accounts set seller_id = 'pwd abc' where id = %L$$, :'acc_a'), 'seller id refuses passwords');
select pg_temp.expect_error(format($$update public.brand_marketplace_accounts set marketplace = 'flipkart' where id = %L$$, :'acc_a'), 'marketplace is read-only');
select pg_temp.expect_error(format($$insert into public.brand_marketplace_accounts (organization_id, brand_id, marketplace, created_by) values (%L, %L, 'flipkart', '00000000-0000-0000-0000-0000000000d2')$$, :'org_a', :'brand_a'), 'created_by spoofing');
update public.brand_marketplace_accounts set notes = 'Ravi handles Seller Central', status = 'registered' where id = :'acc_a';

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000d3', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d2';
select public.create_organization('Onboarding Org B') as org_b \gset
select pg_temp.expect_count('select * from public.client_onboarding_profiles', 0, 'B cannot see A profiles');
select pg_temp.expect_count('select * from public.brand_marketplace_accounts', 0, 'B cannot see A accounts');
select pg_temp.expect_error(format($$insert into public.brand_marketplace_accounts (organization_id, brand_id, marketplace, created_by) values (%L, %L, 'flipkart', auth.uid())$$, :'org_b', :'brand_a'), 'B cannot add accounts to A brand');
update public.brand_marketplace_accounts set seller_id = 'HACKED';
delete from public.client_onboarding_profiles;
reset role;
select pg_temp.expect_count($$select * from public.brand_marketplace_accounts where seller_id = 'A1B2C3D4E5'$$, 1, 'B update had no effect');
select pg_temp.expect_count('select * from public.client_onboarding_profiles', 1, 'B delete had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d3';
select pg_temp.expect_count('select * from public.brand_marketplace_accounts', 1, 'viewer reads A accounts');
select pg_temp.expect_error(format($$insert into public.brand_marketplace_accounts (organization_id, brand_id, marketplace, created_by) values (%L, %L, 'flipkart', auth.uid())$$, :'org_a', :'brand_a'), 'viewer cannot add accounts');
update public.client_onboarding_profiles set legal_name = 'Changed';
reset role;
select pg_temp.expect_count($$select * from public.client_onboarding_profiles where legal_name = 'Steelnest Homeware Pvt Ltd'$$, 1, 'viewer update had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.client_onboarding_profiles', 'anon cannot read profiles');
select pg_temp.expect_error('select * from public.brand_marketplace_accounts', 'anon cannot read accounts');
reset role;

-- ---------------------------------------------------------------- cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
delete from public.brands where id = :'brand_a';
select pg_temp.expect_count('select * from public.client_onboarding_profiles', 0, 'profile removed with the brand');
select pg_temp.expect_count('select * from public.brand_marketplace_accounts', 0, 'accounts removed with the brand');
reset role;

\echo 'ALL CLIENT ONBOARDING RLS TESTS PASSED'
