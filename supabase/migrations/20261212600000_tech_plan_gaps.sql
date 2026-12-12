-- Tech plan gaps: audit finding limitations and missing-detail requests
--
-- 1. audit_findings.data_limitations: what each finding could not check
--    (for example "only 6 pages were read"). Filled by the audit; shown on
--    the report next to the evidence and confidence level.
-- 2. client_requests can now also be raised by ElevanX staff, to ask the
--    brand for product details the catalogue is missing (ingredients,
--    sizes, manufacturer details...). ElevanX never invents these. The
--    client answers in the portal through answer_client_request().
--    Requests the client raised keep working as before.
--
-- Safe to run more than once. No line is longer than 80 characters, so it
-- also runs through the 4-step file in supabase/sql-editor/.

-- ---------------------------------------------------------------------------
-- audit_findings: data limitations
-- ---------------------------------------------------------------------------
alter table public.audit_findings
  add column if not exists data_limitations text;

alter table public.audit_findings
  drop constraint if exists audit_findings_data_limitations_len;

alter table public.audit_findings
  add constraint audit_findings_data_limitations_len
  check (data_limitations is null or char_length(data_limitations) <= 1000);

-- ---------------------------------------------------------------------------
-- client_requests: raised by ElevanX, answered by the client
-- ---------------------------------------------------------------------------
alter table public.client_requests
  add column if not exists raised_by text not null default 'client',
  add column if not exists client_answer text,
  add column if not exists answered_by uuid
    references auth.users (id) on delete set null,
  add column if not exists answered_at timestamptz;

alter table public.client_requests
  drop constraint if exists client_requests_raised_by_check;

alter table public.client_requests
  add constraint client_requests_raised_by_check
  check (raised_by in ('client', 'elevanx'));

alter table public.client_requests
  drop constraint if exists client_requests_answer_len;

alter table public.client_requests
  add constraint client_requests_answer_len
  check (client_answer is null or char_length(client_answer) <= 4000);

-- Clients can only raise their own requests.
drop policy if exists "brand clients insert client requests"
  on public.client_requests;

create policy "brand clients insert client requests"
  on public.client_requests
  for insert to authenticated
  with check (
    public.is_brand_client_admin(brand_id)
    and created_by = (select auth.uid())
    and raised_by = 'client'
    and status = 'open'
    and response is null
    and client_answer is null
    and resolved_at is null
  );

-- Staff can ask a brand for information.
drop policy if exists "staff insert client requests"
  on public.client_requests;

create policy "staff insert client requests" on public.client_requests
  for insert to authenticated
  with check (
    public.can_write_org(organization_id)
    and created_by = (select auth.uid())
    and raised_by = 'elevanx'
    and status = 'open'
    and client_answer is null
    and resolved_at is null
  );

-- A client_admin of the brand answers an open ElevanX request.
create or replace function public.answer_client_request(
  request uuid, answer text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_brand uuid;
begin
  if coalesce(char_length(btrim(answer)), 0) < 2 then
    raise exception 'Write your answer' using errcode = '22023';
  end if;
  select r.brand_id into target_brand
  from public.client_requests r
  where r.id = request
    and r.raised_by = 'elevanx'
    and r.status in ('open', 'in_progress');
  if target_brand is null
    or not public.is_brand_client_admin(target_brand) then
    raise exception 'Not found or already closed' using errcode = '42501';
  end if;
  update public.client_requests
  set client_answer = btrim(left(answer, 4000)),
    answered_by = auth.uid(),
    answered_at = now(),
    status = 'in_progress',
    updated_at = now()
  where id = request;
end;
$$;

revoke all on function public.answer_client_request(uuid, text)
  from anon, public;

grant execute on function public.answer_client_request(uuid, text)
  to authenticated;
