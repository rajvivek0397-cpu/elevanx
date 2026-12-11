-- Brand Health Audit results
-- The audit engine (server-side, run as the signed-in staff member) writes
-- its structured report onto the audit job. RLS is unchanged: only members of
-- the job's organization can read it, and only staff can update it.

alter table public.audit_jobs
  -- basic: website only (lead generation). advanced: website + catalogue.
  add column audit_type text not null default 'basic' check (audit_type in ('basic', 'advanced')),
  add column overall_score smallint check (overall_score is null or overall_score between 0 and 100),
  add column report jsonb check (report is null or jsonb_typeof(report) = 'object'),
  add column model text check (model is null or char_length(model) <= 80),
  add column pages_analyzed smallint check (pages_analyzed is null or pages_analyzed between 0 and 100);

-- Only a completed job carries a report or score.
alter table public.audit_jobs
  add constraint audit_jobs_report_only_when_completed
  check (status = 'completed' or (report is null and overall_score is null));
