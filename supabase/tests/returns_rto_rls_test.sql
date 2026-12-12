-- RLS tests for Returns & RTO Intelligence: orders, order_items, returns,
-- returns_reports and the command centre summary view. Agency isolation,
-- brand-level isolation for client users, and cascades.
-- Run on a scratch database after the migrations (see scripts/test-db.sh).
\set ON_ERROR_STOP 1

-- f1 agency owner, f2 client of brand R1, f3 other agency.
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-0000000000f1', 'owner@returns.test', now()),
  ('00000000-0000-0000-0000-0000000000f2', 'client@bottles.test', now()),
  ('00000000-0000-0000-0000-0000000000f3', 'other@returns.test', now());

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
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select public.create_organization('Returns Agency') as org \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org', 'Bottle Co', 'Home', auth.uid()) returning id as r1 \gset
insert into public.brands (organization_id, name, category, created_by)
values (:'org', 'Snack Co', 'Food', auth.uid()) returning id as r2 \gset
insert into public.products (organization_id, brand_id, sku, name, mrp, selling_price, created_by)
values (:'org', :'r1', 'BOT1001', 'Steel bottle', 999, 649, auth.uid()) returning id as p1 \gset

insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, period_start, period_end, created_by)
values (:'org', :'r1', 'amazon', 'sales', 'orders.csv', 2, 1, '2026-11-01', '2026-11-30', auth.uid()) returning id as u1 \gset
insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, period_start, period_end, created_by)
values (:'org', :'r1', 'amazon', 'returns', 'returns.csv', 1, 1, '2026-11-05', '2026-11-20', auth.uid()) returning id as u2 \gset
insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, period_start, period_end, created_by)
values (:'org', :'r2', 'flipkart', 'sales', 'fk.csv', 1, 1, '2026-11-01', '2026-11-30', auth.uid()) returning id as u3 \gset
select pg_temp.expect_error(format($$insert into public.marketplace_report_uploads (organization_id, brand_id, marketplace, kind, file_name, row_count, sku_count, created_by) values (%L, %L, 'amazon', 'refunds', 'x', 1, 1, auth.uid())$$, :'org', :'r1'), 'unknown report kind');

insert into public.orders (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, order_date, payment_method, customer_pincode, courier_partner)
values (:'org', :'r1', :'u1', 'amazon', 'AMZ12345', '2026-11-02', 'prepaid', '302001', 'Delhivery') returning id as o1 \gset
insert into public.orders (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, order_date, payment_method, customer_pincode)
values (:'org', :'r1', :'u1', 'amazon', 'AMZ12346', '2026-11-03', 'cod', '110001') returning id as o2 \gset
insert into public.orders (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, order_date)
values (:'org', :'r2', :'u3', 'flipkart', 'OD1', '2026-11-03') returning id as o3 \gset
select pg_temp.expect_error(format($$insert into public.orders (organization_id, brand_id, upload_id, marketplace, marketplace_order_id) values (%L, %L, %L, 'amazon', 'AMZ12345')$$, :'org', :'r1', :'u1'), 'one row per marketplace order');
select pg_temp.expect_error(format($$insert into public.orders (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, customer_pincode) values (%L, %L, %L, 'amazon', 'X1', '12345')$$, :'org', :'r1', :'u1'), 'pincode must be 6 digits');
select pg_temp.expect_error(format($$insert into public.orders (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, payment_method) values (%L, %L, %L, 'amazon', 'X2', 'cheque')$$, :'org', :'r1', :'u1'), 'payment method is checked');

insert into public.order_items (organization_id, brand_id, order_id, sku, quantity, item_value, item_status)
values (:'org', :'r1', :'o1', 'BOT1001', 1, 649, 'returned'),
  (:'org', :'r1', :'o2', 'BOT1001', 1, 649, 'rto'),
  (:'org', :'r2', :'o3', 'SN-1', 2, 100, 'delivered');
select pg_temp.expect_error(format($$insert into public.order_items (organization_id, brand_id, order_id, sku, quantity) values (%L, %L, %L, 'bot1001', 1)$$, :'org', :'r1', :'o1'), 'SKU must be upper-case');

-- Customer return and RTO for the same SKU are separate return types.
insert into public.returns (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, sku, return_type, return_reason, reason_category, quantity, order_value, return_status, return_date, source)
values (:'org', :'r1', :'u2', 'amazon', 'AMZ12345', 'BOT1001', 'customer_return', 'Item damaged', 'damaged', 1, 649, 'received', '2026-11-10', 'returns_report'),
  (:'org', :'r1', :'u1', 'amazon', 'AMZ12346', 'BOT1001', 'rto', 'Customer refused COD', 'customer_refused', 1, 649, 'received', null, 'orders_report');
select pg_temp.expect_error(format($$insert into public.returns (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, sku, return_type, quantity, source) values (%L, %L, %L, 'amazon', 'AMZ1', 'BOT1001', 'exchange', 1, 'returns_report')$$, :'org', :'r1', :'u2'), 'return type is customer_return or rto');
select pg_temp.expect_error(format($$insert into public.returns (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, sku, return_type, quantity, source) values (%L, %L, %L, 'amazon', 'AMZ12345', 'BOT1001', 'rto', 1, 'returns_report')$$, :'org', :'r1', :'u2'), 'one return per order line');
select pg_temp.expect_error(format($$insert into public.returns (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, sku, return_type, quantity, return_status, source) values (%L, %L, %L, 'amazon', 'AMZ9', 'BOT1001', 'rto', 1, 'lost', 'returns_report')$$, :'org', :'r1', :'u2'), 'return status is checked');

select pg_temp.expect_count('select 1 where public.link_brand_returns(' || quote_literal(:'r1') || ') = 6', 1, 'links 2 returns to orders, 2 returns and 2 items to the product');
select pg_temp.expect_count(format('select * from public.returns where order_id is not null and product_id = %L', :'p1'), 2, 'returns linked to order and product');

insert into public.returns_reports (organization_id, brand_id, report, inputs_hash, created_by)
values (:'org', :'r1', '{"headline":"x"}', repeat('a', 64), auth.uid());
select pg_temp.expect_error(format($$insert into public.returns_reports (organization_id, brand_id, report, inputs_hash, created_by) values (%L, %L, '{}', %L, '00000000-0000-0000-0000-0000000000f2')$$, :'org', :'r2', repeat('b', 64)), 'report author spoofing');

select pg_temp.expect_count(format('select * from public.returns_brand_summary where brand_id = %L and shipped_units = 2 and customer_return_units = 1 and rto_units = 1 and returned_value = 1298', :'r1'), 1, 'summary view adds up the brand');
select pg_temp.expect_count('select * from public.returns_brand_summary', 2, 'summary has both brands');

insert into public.brand_invites (organization_id, brand_id, email, role, invited_by)
values (:'org', :'r1', 'client@bottles.test', 'client_viewer', auth.uid());
reset role;

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f2';
select pg_temp.expect_count('select 1 where public.accept_brand_invites() = 1', 1, 'client joins Bottle Co');

-- ---------------------------------------------------------------- client of brand R1
select pg_temp.expect_count('select * from public.orders', 2, 'client sees only own orders');
select pg_temp.expect_count('select * from public.order_items', 2, 'client sees only own order items');
select pg_temp.expect_count('select * from public.returns', 2, 'client sees only own returns');
select pg_temp.expect_count('select * from public.returns_reports', 1, 'client sees own returns report');
select pg_temp.expect_count('select * from public.returns_brand_summary', 1, 'client summary has only own brand');
select pg_temp.expect_error(format($$insert into public.returns (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, sku, return_type, quantity, source) values (%L, %L, %L, 'amazon', 'FAKE', 'BOT1001', 'rto', 1, 'returns_report')$$, :'org', :'r1', :'u2'), 'client cannot add returns');
select pg_temp.expect_error(format($$insert into public.orders (organization_id, brand_id, upload_id, marketplace, marketplace_order_id) values (%L, %L, %L, 'amazon', 'FAKE')$$, :'org', :'r1', :'u1'), 'client cannot add orders');
update public.returns set quantity = 99;
delete from public.orders;
delete from public.returns_reports;
select pg_temp.expect_count('select 1 where public.link_brand_returns(' || quote_literal(:'r1') || ') = 0', 1, 'client link call changes nothing');
reset role;

-- ---------------------------------------------------------------- other agency
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f3';
select public.create_organization('Rival Agency') as org2 \gset
select pg_temp.expect_count('select * from public.orders', 0, 'other agency sees no orders');
select pg_temp.expect_count('select * from public.returns', 0, 'other agency sees no returns');
select pg_temp.expect_count('select * from public.returns_brand_summary', 0, 'other agency sees no summary');
select pg_temp.expect_error(format($$insert into public.returns (organization_id, brand_id, upload_id, marketplace, marketplace_order_id, sku, return_type, quantity, source) values (%L, %L, %L, 'amazon', 'X', 'BOT1001', 'rto', 1, 'returns_report')$$, :'org', :'r1', :'u2'), 'cannot write into another agency');
select pg_temp.expect_error(format($$insert into public.orders (organization_id, brand_id, upload_id, marketplace, marketplace_order_id) values (%L, %L, %L, 'amazon', 'X')$$, :'org2', :'r1', :'u1'), 'cannot point an order at another agency brand');
update public.returns set quantity = 99;
reset role;

set role anon;
select pg_temp.expect_error('select * from public.returns', 'anon cannot read returns');
select pg_temp.expect_error('select * from public.returns_brand_summary', 'anon cannot read the summary');
reset role;

-- ---------------------------------------------------------------- nothing changed, then cascades
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000f1';
select pg_temp.expect_count('select * from public.returns where quantity = 1', 2, 'returns unchanged by client and rival');
select pg_temp.expect_count(format('select * from public.orders where brand_id = %L', :'r1'), 2, 'orders unchanged by client');
select pg_temp.expect_count('select * from public.returns_reports', 1, 'report unchanged by client');

delete from public.marketplace_report_uploads where id = :'u2';
select pg_temp.expect_count('select * from public.returns', 1, 'removing a returns report removes its returns');
delete from public.products where id = :'p1';
select pg_temp.expect_count('select * from public.returns where product_id is null', 1, 'deleting a product keeps the return');
delete from public.marketplace_report_uploads where id = :'u1';
select pg_temp.expect_count(format('select * from public.orders where brand_id = %L', :'r1'), 0, 'removing an orders report removes its orders');
select pg_temp.expect_count(format('select * from public.order_items where brand_id = %L', :'r1'), 0, 'and their items');
select pg_temp.expect_count('select * from public.returns', 0, 'and the returns found in it');
delete from public.brands where id = :'r2';
select pg_temp.expect_count('select * from public.orders', 0, 'orders removed with the brand');
reset role;

\echo 'ALL RETURNS & RTO RLS TESTS PASSED'
