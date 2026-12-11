-- Launch readiness audit
-- A third audit type for brands with no website and no marketplace listings
-- yet. It audits the brand's checklist answers, catalogue and margins, so the
-- website is optional for it. Written as ONE statement so it also runs in SQL
-- tools that accept a single command at a time. RLS is unchanged.

alter table public.audit_jobs
  alter column website_url drop not null,
  drop constraint audit_jobs_audit_type_check,
  add constraint audit_jobs_audit_type_check check (audit_type in ('basic', 'advanced', 'launch')),
  add constraint audit_jobs_website_required check (audit_type = 'launch' or website_url is not null),
  add column launch_inputs jsonb check (launch_inputs is null or jsonb_typeof(launch_inputs) = 'object');
