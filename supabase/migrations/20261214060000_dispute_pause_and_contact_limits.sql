-- Two new limits on contacting a borrower.
-- Needs 20261214050000_promises_to_pay.sql first.
--   * An unanswered dispute pauses contact on its loan until the lender
--     replies. The lender's own pause is stored separately, so a reply
--     never removes it.
--   * Each lender has a daily and a weekly contact limit per borrower,
--     counted across all of that borrower's loans with them.
-- Agents must not learn about disputes. loans.status, which they can read,
-- says only "paused". Why it is paused is kept where they cannot read it.

-- ------------------------------------------------- the lender's own pause

create table public.loan_pauses (
  loan_id uuid primary key,
  org_id uuid not null,
  paused_by uuid references public.profiles (id) on delete set null,
  paused_at timestamptz not null default now(),
  foreign key (loan_id, org_id) references public.loans (id, org_id) on delete cascade
);
create index on public.loan_pauses (org_id);
create index on public.loan_pauses (paused_by);

alter table public.loan_pauses enable row level security;
create policy pause_read on public.loan_pauses for select to authenticated using (
  (select private.my_role()) = 'lender' and org_id = (select private.my_org()));
revoke all on public.loan_pauses from anon, authenticated;
grant select on public.loan_pauses to authenticated;
grant all on public.loan_pauses to service_role;

-- Every pause so far was made by a lender.
insert into public.loan_pauses (loan_id, org_id)
select id, org_id from public.loans where status = 'paused';

-- ------------------------------------------------------------ loan status

-- What an open loan's status must be. Nothing else decides it.
create function private.pause_status(p_loan_id uuid) returns public.loan_status
language sql volatile security definer set search_path = '' as $$
  select case when exists (
      select 1 from public.loan_pauses where loan_id = p_loan_id)
    or exists (
      select 1 from public.contact_disputes d
      join public.contact_attempts a on a.id = d.contact_attempt_id
      where a.loan_id = p_loan_id and d.reply is null)
    then 'paused'::public.loan_status else 'active'::public.loan_status end
$$;

-- Locks the loan first, so a dispute, a resume and a new contact on the same
-- loan take turns. Writes only on a real change: otherwise updated_at would
-- tell an agent that something happened to a loan that was already paused.
create function private.refresh_loan_status(p_loan_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_current public.loan_status;
  v_wanted public.loan_status;
begin
  select status into v_current from public.loans where id = p_loan_id for update;
  if v_current is null or v_current = 'closed' then
    return;
  end if;
  v_wanted := private.pause_status(p_loan_id);
  if v_wanted <> v_current then
    update public.loans set status = v_wanted where id = p_loan_id;
  end if;
end $$;

-- Second layer: even server code holding the secret key cannot set a status
-- that disagrees with the pauses and disputes.
create function private.check_loan_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'paused' then
      raise exception 'Add the loan first, then pause it with set_loans_paused()';
    end if;
  elsif new.status is distinct from old.status and new.status <> 'closed'
        and new.status <> private.pause_status(new.id) then
    raise exception 'Use set_loans_paused() to pause or resume a loan';
  end if;
  return new;
end $$;
create trigger check_loan_status before insert or update of status on public.loans
for each row execute function private.check_loan_status();

create function private.dispute_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_attempt uuid := case when tg_op = 'DELETE' then old.contact_attempt_id
                         else new.contact_attempt_id end;
begin
  perform private.refresh_loan_status(
    (select loan_id from public.contact_attempts where id = v_attempt));
  return null;
end $$;
create trigger dispute_changed
after insert or delete or update of reply on public.contact_disputes
for each row execute function private.dispute_changed();

-- Disputes already waiting for a reply pause their loans now.
do $$ begin
  perform private.refresh_loan_status(loan_id) from (
    select distinct a.loan_id from public.contact_disputes d
    join public.contact_attempts a on a.id = d.contact_attempt_id
    where d.reply is null) waiting;
end $$;

-- Adds or removes the lender's own pause. "held" counts the chosen loans
-- that stay paused after a resume because a dispute is waiting for a reply.
create function public.set_loans_paused(p_loan_ids uuid[], p_paused boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := private.my_org();
  v_ids uuid[];
  v_changed uuid[];
  v_id uuid;
  v_held integer;
begin
  if private.my_role() is distinct from 'lender' then
    raise exception 'Only lenders can pause or resume loans' using errcode = '42501';
  end if;
  if p_paused is null or coalesce(cardinality(p_loan_ids), 0) not between 1 and 100 then
    raise exception 'Choose 1 to 100 loans';
  end if;

  select coalesce(array_agg(id), '{}') into v_ids from (
    select id from public.loans
    where id = any (p_loan_ids) and org_id = v_org and status <> 'closed'
    order by id for update) mine;

  if p_paused then
    with changed as (
      insert into public.loan_pauses (loan_id, org_id, paused_by)
      select id, v_org, auth.uid() from unnest(v_ids) as t (id)
      on conflict (loan_id) do nothing returning loan_id)
    select coalesce(array_agg(loan_id), '{}') into v_changed from changed;
  else
    with changed as (
      delete from public.loan_pauses where loan_id = any (v_ids) returning loan_id)
    select coalesce(array_agg(loan_id), '{}') into v_changed from changed;
  end if;

  foreach v_id in array v_ids loop
    perform private.refresh_loan_status(v_id);
  end loop;

  if cardinality(v_changed) > 0 then
    insert into public.audit_log (org_id, actor_id, action, details)
    values (v_org, auth.uid(),
      case when p_paused then 'loans_paused' else 'loans_resumed' end,
      jsonb_build_object('loan_ids', v_changed));
  end if;

  select count(*) into v_held from public.loans
  where not p_paused and id = any (v_ids) and status = 'paused';
  return jsonb_build_object('count', cardinality(v_ids), 'held', v_held);
end $$;

-- From now on the function above is the only way to pause or resume.
drop policy loan_lender_update on public.loans;
revoke update (status) on public.loans from authenticated;

-- Why loans are paused, for the lender only. Runs with the caller's own rights.
create function public.lender_pause_reasons(p_loan_ids uuid[])
returns table (loan_id uuid, by_lender boolean, by_dispute boolean)
language sql stable set search_path = '' as $$
  select l.id,
    exists (select 1 from public.loan_pauses p where p.loan_id = l.id),
    exists (select 1 from public.contact_disputes d
            join public.contact_attempts a on a.id = d.contact_attempt_id
            where a.loan_id = l.id and d.reply is null)
  from public.loans l
  where private.my_role() = 'lender' and l.org_id = private.my_org()
    and l.status = 'paused' and l.id = any (p_loan_ids)
$$;

-- -------------------------------------------------------- contact limits

-- The upper bounds catch typing mistakes.
alter table public.organizations
  add column daily_contact_limit integer not null default 1
    check (daily_contact_limit between 1 and 10),
  add column weekly_contact_limit integer not null default 3
    check (weekly_contact_limit between 1 and 70),
  add check (weekly_contact_limit >= daily_contact_limit);

create function public.set_contact_limits(p_daily integer, p_weekly integer)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_old public.organizations;
begin
  if private.my_role() is distinct from 'lender' then
    raise exception 'Only lenders can set contact limits' using errcode = '42501';
  end if;
  if p_daily is null or p_weekly is null or p_daily not between 1 and 10
     or p_weekly not between p_daily and 70 then
    return jsonb_build_object('saved', false, 'reason', 'limits_invalid');
  end if;

  select * into v_old from public.organizations where id = private.my_org() for update;
  if (v_old.daily_contact_limit, v_old.weekly_contact_limit)
     is distinct from (p_daily, p_weekly) then
    update public.organizations
    set daily_contact_limit = p_daily, weekly_contact_limit = p_weekly
    where id = v_old.id;
    insert into public.audit_log (org_id, actor_id, action, details)
    values (v_old.id, auth.uid(), 'contact_limits_changed', jsonb_build_object(
      'from', jsonb_build_array(v_old.daily_contact_limit, v_old.weekly_contact_limit),
      'to', jsonb_build_array(p_daily, p_weekly)));
  end if;
  return jsonb_build_object('saved', true);
end $$;

-- Which limit stops a new contact on this loan, if any. Days start at
-- midnight IST and weeks on Monday. Every contact Duezy allowed counts, on
-- any channel, by any agent and whatever the outcome. Two borrower records
-- linked to the same login count as one borrower.
create function private.contact_limit_reached(p_loan_id uuid, p_at timestamptz)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v record;
  v_day timestamp := date_trunc('day', p_at at time zone 'Asia/Kolkata');
  v_today bigint;
  v_week bigint;
begin
  select l.org_id, l.borrower_id, b.user_id into v
  from public.loans l join public.borrowers b on b.id = l.borrower_id
  where l.id = p_loan_id;

  -- Agents contacting one borrower about different loans take turns here,
  -- so both cannot use the last contact.
  perform pg_advisory_xact_lock(hashtextextended(
    'contact:' || v.org_id::text || coalesce(v.user_id, v.borrower_id)::text, 0));

  select count(*) filter (where a.started_at >= v_day at time zone 'Asia/Kolkata'),
         count(*)
  into v_today, v_week
  from public.borrowers b
  join public.loans l on l.borrower_id = b.id
  join public.contact_attempts a on a.loan_id = l.id
  where b.org_id = v.org_id and (b.id = v.borrower_id or b.user_id = v.user_id)
    and a.started_at >= date_trunc('week', v_day) at time zone 'Asia/Kolkata';

  return (select case when v_week >= o.weekly_contact_limit then 'weekly_limit'
                      when v_today >= o.daily_contact_limit then 'daily_limit' end
          from public.organizations o where o.id = v.org_id);
end $$;

-- ------------------------------------------------------ starting a contact

-- Second layer, as before for contact hours: even server code holding the
-- secret key cannot record a contact on a paused loan or above a limit.
create or replace function private.enforce_contact_hours() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.started_at := old.started_at;
    return new;
  end if;
  perform 1 from public.loans where id = new.loan_id for update;
  new.started_at := private.current_ts();
  if not public.is_contact_allowed(new.started_at) then
    raise exception 'Contact is allowed only from 8 am to 7 pm IST';
  end if;
  if (select status from public.loans where id = new.loan_id) <> 'active' then
    raise exception 'Contact is not allowed on a paused or closed loan';
  end if;
  if private.contact_limit_reached(new.loan_id, new.started_at) is not null then
    raise exception 'The contact limit for this borrower is reached';
  end if;
  return new;
end $$;

-- The same as before, plus the limits. A paused loan gives one answer
-- whatever the cause, so it does not reveal a dispute.
create or replace function public.start_contact(
  p_loan_id uuid, p_channel public.contact_channel)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_loan public.loans;
  v_phone text;
  v_code text;
  v_attempt uuid;
  v_code_id uuid := gen_random_uuid();
  v_now timestamptz;
  v_limit text;
begin
  if private.my_role() is distinct from 'agent' then
    raise exception 'Only agents can start a contact' using errcode = '42501';
  end if;

  -- Locking the loan makes two simultaneous requests take turns.
  select * into v_loan from public.loans
  where id = p_loan_id and assigned_agent_id = auth.uid()
    and org_id = private.my_org()
  for update;
  if not found then
    raise exception 'Loan not found or not assigned to you' using errcode = '42501';
  end if;

  -- Read the clock after any wait for the lock.
  v_now := private.current_ts();

  if not public.is_contact_allowed(v_now) then
    insert into public.audit_log (org_id, actor_id, action, details)
    values (v_loan.org_id, auth.uid(), 'contact_blocked',
      jsonb_build_object('loan_id', p_loan_id, 'channel', p_channel,
                         'reason', 'outside_hours'));
    return jsonb_build_object('allowed', false, 'reason', 'outside_hours');
  end if;

  if v_loan.status <> 'active' then
    return jsonb_build_object('allowed', false, 'reason', 'loan_not_active');
  end if;

  select phone into v_phone from public.borrower_phones
  where borrower_id = v_loan.borrower_id;
  if v_phone is null then
    return jsonb_build_object('allowed', false, 'reason', 'no_phone');
  end if;

  v_limit := private.contact_limit_reached(p_loan_id, v_now);
  if v_limit is not null then
    insert into public.audit_log (org_id, actor_id, action, details)
    values (v_loan.org_id, auth.uid(), 'contact_blocked',
      jsonb_build_object('loan_id', p_loan_id, 'channel', p_channel,
                         'reason', v_limit));
    return jsonb_build_object('allowed', false, 'reason', v_limit);
  end if;

  -- A new code cancels any earlier unused code for this loan.
  update public.caller_codes c set expires_at = v_now
  from public.contact_attempts a
  where a.id = c.contact_attempt_id and a.loan_id = p_loan_id
    and c.used_at is null and c.expires_at > v_now;

  insert into public.contact_attempts (org_id, loan_id, agent_id, channel, started_at)
  values (v_loan.org_id, p_loan_id, auth.uid(), p_channel, v_now)
  returning id into v_attempt;

  -- gen_random_uuid() is cryptographically strong; random() is not.
  v_code := lpad(((('x' || left(gen_random_uuid()::text, 8))::bit(32)::bigint)
                  % 1000000)::text, 6, '0');
  insert into public.caller_codes (id, contact_attempt_id, code_hash, expires_at)
  values (v_code_id, v_attempt,
          sha256(convert_to(v_code_id::text || v_code, 'UTF8')),
          v_now + interval '10 minutes');

  return jsonb_build_object('allowed', true, 'attempt_id', v_attempt,
    'phone', v_phone, 'code', v_code, 'expires_at', v_now + interval '10 minutes');
end $$;

-- ---------------------------------------------------------------- grants

revoke execute on function private.pause_status(uuid),
  private.refresh_loan_status(uuid), private.check_loan_status(),
  private.dispute_changed(), private.contact_limit_reached(uuid, timestamptz)
  from public;
revoke execute on function public.set_loans_paused(uuid[], boolean),
  public.lender_pause_reasons(uuid[]),
  public.set_contact_limits(integer, integer) from public, anon;
grant execute on function public.set_loans_paused(uuid[], boolean),
  public.lender_pause_reasons(uuid[]),
  public.set_contact_limits(integer, integer) to authenticated;
