-- Deleting a brand must never be blocked by data that belongs to it.
-- Every table linked to a brand (directly or through another linked table)
-- has to use ON DELETE CASCADE or SET NULL. A NO ACTION / RESTRICT foreign key
-- anywhere in that tree would make the Delete brand button fail.
\set ON_ERROR_STOP 1

do $$
declare blockers text;
begin
  with recursive casc(tbl) as (
    select 'public.brands'::regclass
    union
    select c.conrelid::regclass
    from pg_constraint c join casc on c.confrelid = casc.tbl
    where c.contype = 'f' and c.confdeltype = 'c'
  )
  select string_agg(format('%s (%s)', c.conrelid::regclass, c.conname), ', ')
    into blockers
  from pg_constraint c join casc on c.confrelid = casc.tbl
  where c.contype = 'f' and c.confdeltype in ('a', 'r');

  if blockers is not null then
    raise exception 'FAIL: these foreign keys would block deleting a brand: %', blockers;
  end if;
  raise notice 'PASS: nothing blocks deleting a brand';
end $$;

\echo 'BRAND DELETE TESTS PASSED'
