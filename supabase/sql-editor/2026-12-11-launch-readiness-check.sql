-- Checks that the Launch readiness audit migration is applied. Read-only.
-- Every column should show true. If one shows false, run
-- supabase/migrations/20261211400000_launch_readiness_audit.sql (safe to re-run).

select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'audit_jobs' and column_name = 'launch_inputs') as launch_inputs_column,
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'audit_jobs' and column_name = 'website_url' and is_nullable = 'YES') as website_optional,
  exists (select 1 from pg_constraint where conname = 'audit_jobs_website_required') as website_rule,
  coalesce((select pg_get_constraintdef(oid) like '%launch%' from pg_constraint where conname = 'audit_jobs_audit_type_check'), false) as launch_type_allowed;
