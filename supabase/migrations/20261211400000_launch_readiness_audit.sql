-- Launch readiness audit
-- A third audit type for brands with no website and no marketplace listings
-- yet. It audits the brand's checklist answers, catalogue and margins, so the
-- website is optional for it. Written as ONE statement so it also runs in SQL
-- tools that accept a single command at a time. RLS is unchanged.
--
-- Safe to run more than once: Postgres applies a single statement all or
-- nothing, and the IF EXISTS / IF NOT EXISTS parts skip what is already there.
-- To check it is applied, run supabase/sql-editor/2026-12-11-launch-readiness-check.sql.

alter table public.audit_jobs
  alter column website_url drop not null,
  drop constraint if exists audit_jobs_audit_type_check,
  drop constraint if exists audit_jobs_website_required,
  add constraint audit_jobs_audit_type_check check (audit_type in ('basic', 'advanced', 'launch')),
  add constraint audit_jobs_website_required check (audit_type = 'launch' or website_url is not null),
  add column if not exists launch_inputs jsonb check (launch_inputs is null or jsonb_typeof(launch_inputs) = 'object');
