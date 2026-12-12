-- RLS and constraint tests for the Creative Intelligence tables.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a9', 'ca@test.local'),
  ('00000000-0000-0000-0000-0000000000b9', 'cb@test.local'),
  ('00000000-0000-0000-0000-0000000000c9', 'cc@test.local');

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a9';
select public.create_organization('Creative Org A') as org_a \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_a', 'Creative Brand A', 'Home & Kitchen', auth.uid()) returning id as brand_a \gset

insert into public.creative_images (organization_id, brand_id, sku, position, file_name, format, width, height, file_bytes, sha256, thumbnail, review_copy, measured, created_by)
values (:'org_a', :'brand_a', 'SAMPLE-ST-001', 1, 'main.jpg', 'jpeg', 2000, 2000, 50000, repeat('a', 64), 'data:image/webp;base64,AAAA', 'AAAA', '{"fill": 0.9}', auth.uid()) returning id as img_a \gset
insert into public.creative_images (organization_id, brand_id, sku, position, file_name, source, source_url, format, width, height, file_bytes, sha256, thumbnail, measured, created_by)
values (:'org_a', :'brand_a', 'SAMPLE-ST-001', 2, 'side.jpg', 'link', 'https://example.com/side.jpg', 'jpeg', 800, 800, 9000, repeat('b', 64), 'data:image/webp;base64,AAAA', '{}', auth.uid());
select pg_temp.expect_error(format($$insert into public.creative_images (organization_id, brand_id, sku, position, file_name, format, width, height, file_bytes, sha256, thumbnail, measured, created_by) values (%L, %L, 'SAMPLE-ST-001', 1, 'main.jpg', 'jpeg', 2000, 2000, 50000, repeat('a', 64), 'data:image/webp;base64,AAAA', '{}', auth.uid())$$, :'org_a', :'brand_a'), 'same file twice for a SKU');
select pg_temp.expect_error(format($$insert into public.creative_images (organization_id, brand_id, sku, position, file_name, format, width, height, file_bytes, sha256, thumbnail, measured, created_by) values (%L, %L, 'SAMPLE-ST-001', 1, 'main.jpg', 'jpeg', 2000, 2000, 50000, repeat('c', 64), 'javascript:alert(1)', '{}', auth.uid())$$, :'org_a', :'brand_a'), 'thumbnail must be a data image');
select pg_temp.expect_error(format($$insert into public.creative_images (organization_id, brand_id, sku, position, file_name, format, width, height, file_bytes, sha256, thumbnail, measured, created_by, source_url) values (%L, %L, 'SAMPLE-ST-001', 1, 'main.jpg', 'jpeg', 2000, 2000, 50000, repeat('d', 64), 'data:image/webp;base64,AAAA', '{}', auth.uid(), 'ftp://x')$$, :'org_a', :'brand_a'), 'source url must be http(s)');
select pg_temp.expect_error(format($$insert into public.creative_images (organization_id, brand_id, sku, position, file_name, format, width, height, file_bytes, sha256, thumbnail, measured, created_by) values (%L, %L, 'SAMPLE-ST-001', 1, 'main.jpg', 'jpeg', 2000, 2000, 50000, repeat('f', 64), 'data:image/webp;base64,AAAA', '{}', '00000000-0000-0000-0000-0000000000b9')$$, :'org_a', :'brand_a'), 'created_by spoofing');
update public.creative_images set shot_type = 'front', shot_type_by = 'ai', vision = '{"shot_type": "front"}', position = 1 where id = :'img_a';
select pg_temp.expect_error(format($$update public.creative_images set shot_type = 'selfie' where id = %L$$, :'img_a'), 'shot type is checked');
select pg_temp.expect_error(format($$update public.creative_images set measured = '{}' where id = %L$$, :'img_a'), 'measurements are read-only');
select pg_temp.expect_error(format($$update public.creative_images set sku = 'OTHER' where id = %L$$, :'img_a'), 'sku is read-only');
select pg_temp.expect_error(format($$update public.creative_images set vision = '[]' where id = %L$$, :'img_a'), 'vision must be an object');

insert into public.creative_briefs (organization_id, brand_id, sku, brief, inputs_hash, created_by)
values (:'org_a', :'brand_a', 'SAMPLE-ST-001', '{"summary": "x"}', repeat('a', 64), auth.uid());
select pg_temp.expect_error(format($$insert into public.creative_briefs (organization_id, brand_id, sku, brief, inputs_hash, created_by) values (%L, %L, 'SAMPLE-ST-001', '{}', %L, auth.uid())$$, :'org_a', :'brand_a', repeat('b', 64)), 'one brief per SKU');
update public.creative_briefs set brief = '{"summary": "y"}', inputs_hash = repeat('c', 64) where brand_id = :'brand_a';
select pg_temp.expect_error(format($$update public.creative_briefs set sku = 'X' where brand_id = %L$$, :'brand_a'), 'brief sku is read-only');

reset role;
insert into public.organization_members (organization_id, user_id, role)
values (:'org_a', '00000000-0000-0000-0000-0000000000c9', 'viewer');

-- ---------------------------------------------------------------- user B (other org)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b9';
select public.create_organization('Creative Org B') as org_b \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org_b', 'Creative Brand B', 'Home & Kitchen', auth.uid()) returning id as brand_b \gset
select pg_temp.expect_count('select * from public.creative_images', 0, 'B cannot see A images');
select pg_temp.expect_count('select * from public.creative_briefs', 0, 'B cannot see A briefs');
select pg_temp.expect_error(format($$insert into public.creative_images (organization_id, brand_id, sku, position, file_name, format, width, height, file_bytes, sha256, thumbnail, measured, created_by) values (%L, %L, 'SAMPLE-ST-001', 1, 'main.jpg', 'jpeg', 2000, 2000, 50000, repeat('9', 64), 'data:image/webp;base64,AAAA', '{}', auth.uid())$$, :'org_b', :'brand_a'), 'B cannot add images to A brand');
update public.creative_images set shot_type = 'other';
delete from public.creative_images;
delete from public.creative_briefs;
reset role;
select pg_temp.expect_count($$select * from public.creative_images where shot_type is distinct from 'other'$$, 2, 'B update had no effect');
select pg_temp.expect_count('select * from public.creative_briefs', 1, 'B brief delete had no effect');

-- ---------------------------------------------------------------- user C (viewer in A)
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c9';
select pg_temp.expect_count('select * from public.creative_images', 2, 'viewer reads A images');
select pg_temp.expect_error(format($$insert into public.creative_images (organization_id, brand_id, sku, position, file_name, format, width, height, file_bytes, sha256, thumbnail, measured, created_by) values (%L, %L, 'SAMPLE-ST-001', 1, 'main.jpg', 'jpeg', 2000, 2000, 50000, repeat('8', 64), 'data:image/webp;base64,AAAA', '{}', auth.uid())$$, :'org_a', :'brand_a'), 'viewer cannot upload');
delete from public.creative_images;
reset role;
select pg_temp.expect_count('select * from public.creative_images', 2, 'viewer delete had no effect');

-- ---------------------------------------------------------------- anon
set role anon;
reset request.jwt.claim.sub;
select pg_temp.expect_error('select * from public.creative_images', 'anon cannot read images');
select pg_temp.expect_error('select * from public.creative_briefs', 'anon cannot read briefs');
reset role;

-- ---------------------------------------------------------------- cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a9';
delete from public.brands where id = :'brand_a';
select pg_temp.expect_count('select * from public.creative_images', 0, 'images removed with the brand');
select pg_temp.expect_count('select * from public.creative_briefs', 0, 'briefs removed with the brand');
reset role;

\echo 'ALL CREATIVE INTELLIGENCE RLS TESTS PASSED'
