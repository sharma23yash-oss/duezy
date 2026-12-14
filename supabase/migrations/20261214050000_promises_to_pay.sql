-- Promise-to-pay tracker. Needs 20261214040000_dispute_replies.sql first.
--   * Agents record a promise together with the contact's outcome.
--   * Only the lender marks a promise kept, partly kept or broken.
--   * Borrowers see their promises and can dispute each one once.
-- Contact hours and paused loans work exactly as before.

create type public.promise_result as enum ('kept', 'partly_kept', 'broken');

create table public.promises (
  id uuid primary key default gen_random_uuid(),
  contact_attempt_id uuid not null unique references public.contact_attempts (id),
  org_id uuid not null,
  loan_id uuid not null,
  agent_id uuid not null references public.profiles (id),
  promised_on date not null,
  amount_paise bigint not null check (amount_paise > 0),
  created_at timestamptz not null default now(),
  -- Empty until the lender confirms what happened.
  result public.promise_result,
  received_paise bigint,
  marked_at timestamptz,
  marked_by uuid references public.profiles (id),
  unique (id, contact_attempt_id),
  foreign key (loan_id, org_id) references public.loans (id, org_id),
  check (case result
    when 'kept' then received_paise is not distinct from amount_paise
    when 'partly_kept' then coalesce(received_paise > 0 and received_paise < amount_paise, false)
    when 'broken' then received_paise is not distinct from 0
    else received_paise is null end),
  check ((result is null) = (marked_at is null))
);
create index on public.promises (org_id, promised_on);
create index on public.promises (loan_id);
create index on public.promises (agent_id);
create index on public.promises (marked_by);

alter table public.promises enable row level security;
-- An agent sees promises on loans assigned to them now, so follow-ups move
-- with the loan. Borrowers use my_promises(). Admins do not see loan data.
create policy promise_read on public.promises for select to authenticated using (
  ((select private.my_role()) = 'lender' and org_id = (select private.my_org()))
  or ((select private.my_role()) = 'agent' and exists (
    select 1 from public.loans l
    where l.id = loan_id and l.assigned_agent_id = (select auth.uid()))));
revoke all on public.promises from anon, authenticated;
grant select on public.promises to authenticated;
grant all on public.promises to service_role;

-- Promise disputes share the dispute table, so lenders reply and resolve as
-- usual. A contact and the promise made in it can each be disputed once.
alter table public.contact_disputes
  add column promise_id uuid unique,
  add foreign key (promise_id, contact_attempt_id)
    references public.promises (id, contact_attempt_id),
  drop constraint contact_disputes_contact_attempt_id_key;
create unique index contact_disputes_one_per_contact
  on public.contact_disputes (contact_attempt_id) where promise_id is null;
create index on public.contact_disputes (contact_attempt_id);

-- Today's date in India, from the same clock as the contact-hours block.
create function private.today_ist() returns date
language sql stable security definer set search_path = '' as $$
  select (private.current_ts() at time zone 'Asia/Kolkata')::date
$$;

-- A passed date alone does not mean broken: the lender has to confirm.
create function private.promise_state(p_on date, p_result public.promise_result)
returns text
language sql stable set search_path = '' as $$
  select case when p_result is not null then p_result::text
              when p_on = private.today_ist() then 'today'
              when p_on > private.today_ist() then 'upcoming'
              else 'to_confirm' end
$$;
revoke execute on function private.today_ist(),
  private.promise_state(date, public.promise_result) from public;
grant execute on function private.today_ist(),
  private.promise_state(date, public.promise_result) to authenticated;

-- -------------------------------------------------- recording an outcome

-- Replaces direct edits, so a promise cannot be recorded without its date
-- and amount, and an outcome cannot be changed once saved.
create function public.record_outcome(
  p_attempt_id uuid, p_outcome public.contact_outcome, p_notes text default null,
  p_promised_on date default null, p_amount_paise bigint default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_attempt public.contact_attempts;
  v_outstanding bigint;
  v_promise uuid;
begin
  if private.my_role() is distinct from 'agent' then
    raise exception 'Only agents can record an outcome' using errcode = '42501';
  end if;
  if p_outcome is null or p_outcome = 'pending' then
    raise exception 'Choose an outcome';
  end if;

  select * into v_attempt from public.contact_attempts
  where id = p_attempt_id and agent_id = auth.uid() and org_id = private.my_org()
  for update;
  if not found then
    raise exception 'Contact not found' using errcode = '42501';
  end if;
  if v_attempt.outcome <> 'pending' then
    return jsonb_build_object('saved', false, 'reason', 'already_recorded');
  end if;

  if p_outcome = 'promised_to_pay' then
    if p_promised_on is null or p_amount_paise is null then
      return jsonb_build_object('saved', false, 'reason', 'promise_needed');
    end if;
    if p_promised_on < private.today_ist() then
      return jsonb_build_object('saved', false, 'reason', 'date_past');
    end if;
    if p_amount_paise <= 0 then
      return jsonb_build_object('saved', false, 'reason', 'amount_invalid');
    end if;
    -- Locked so a CSV upload cannot lower the balance between check and save.
    select outstanding_paise into v_outstanding from public.loans
    where id = v_attempt.loan_id for share;
    if p_amount_paise > v_outstanding then
      return jsonb_build_object('saved', false, 'reason', 'amount_too_high');
    end if;

    insert into public.promises
      (contact_attempt_id, org_id, loan_id, agent_id, promised_on, amount_paise)
    values (v_attempt.id, v_attempt.org_id, v_attempt.loan_id, auth.uid(),
            p_promised_on, p_amount_paise)
    returning id into v_promise;
    insert into public.audit_log (org_id, actor_id, action, details)
    values (v_attempt.org_id, auth.uid(), 'promise_recorded',
      jsonb_build_object('promise_id', v_promise));
  end if;

  update public.contact_attempts
  set outcome = p_outcome, notes = nullif(btrim(p_notes, E' \t\r\n'), '')
  where id = v_attempt.id;
  return jsonb_build_object('saved', true);
end $$;

drop policy contact_agent_update on public.contact_attempts;
revoke update (outcome, notes) on public.contact_attempts from authenticated;

-- ------------------------------------------------------ lender and agent
-- The three read functions run with the caller's own rights.

create function public.lender_promise_totals()
returns table (
  state text, promise_count bigint, amount_paise bigint, received_paise bigint)
language sql stable set search_path = '' as $$
  select private.promise_state(p.promised_on, p.result), count(*),
         sum(p.amount_paise)::bigint, coalesce(sum(p.received_paise), 0)::bigint
  from public.promises p
  where p.org_id = private.my_org() and private.my_role() = 'lender'
  group by 1
$$;

-- Promises still open are listed soonest first, finished ones latest first.
create function public.lender_promises(
  p_states text[], p_limit integer default 25, p_offset integer default 0)
returns table (
  id uuid,
  state text,
  promised_on date,
  amount_paise bigint,
  received_paise bigint,
  marked_at timestamptz,
  created_at timestamptz,
  borrower_name text,
  loan_number text,
  agent_name text,
  dispute_status public.dispute_status,
  total_count bigint)
language sql stable set search_path = '' as $$
  select p.id, private.promise_state(p.promised_on, p.result), p.promised_on,
         p.amount_paise, p.received_paise, p.marked_at, p.created_at,
         b.full_name, l.loan_number, a.full_name, d.status, count(*) over ()
  from public.promises p
  join public.loans l on l.id = p.loan_id
  join public.borrowers b on b.id = l.borrower_id
  join public.profiles a on a.id = p.agent_id
  left join public.contact_disputes d on d.promise_id = p.id
  where p.org_id = private.my_org() and private.my_role() = 'lender'
    and private.promise_state(p.promised_on, p.result) = any (p_states)
  order by case when p.result is null then p.promised_on end,
           p.promised_on desc, p.created_at desc, p.id
  limit least(p_limit, 100) offset p_offset
$$;

create function public.agent_follow_ups()
returns table (
  promise_id uuid,
  loan_id uuid,
  borrower_name text,
  loan_number text,
  loan_status public.loan_status,
  amount_paise bigint)
language sql stable set search_path = '' as $$
  select p.id, l.id, b.full_name, l.loan_number, l.status, p.amount_paise
  from public.promises p
  join public.loans l on l.id = p.loan_id
  join public.borrowers b on b.id = l.borrower_id
  where private.my_role() = 'agent' and l.assigned_agent_id = auth.uid()
    and l.status <> 'closed' and p.result is null
    and p.promised_on = private.today_ist()
  order by p.amount_paise desc, p.id
$$;

-- The lender can correct a mistake by marking again, or clear the mark with
-- a null result. Every change is logged. Loan balances are not touched.
create function public.mark_promise(
  p_promise_id uuid, p_result public.promise_result, p_received_paise bigint default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_promise public.promises;
  v_received bigint;
begin
  if private.my_role() is distinct from 'lender' then
    raise exception 'Only lenders can confirm a payment' using errcode = '42501';
  end if;
  select * into v_promise from public.promises
  where id = p_promise_id and org_id = private.my_org()
  for update;
  if not found then
    raise exception 'Promise not found' using errcode = '42501';
  end if;

  -- The borrower has until the end of the promised day.
  if p_result in ('partly_kept', 'broken')
     and v_promise.promised_on >= private.today_ist() then
    return jsonb_build_object('saved', false, 'reason', 'too_early');
  end if;
  if p_result = 'partly_kept' and (p_received_paise is null
     or p_received_paise <= 0 or p_received_paise >= v_promise.amount_paise) then
    return jsonb_build_object('saved', false, 'reason', 'received_invalid');
  end if;
  v_received := case p_result when 'kept' then v_promise.amount_paise
                              when 'partly_kept' then p_received_paise
                              when 'broken' then 0 end;

  update public.promises set
    result = p_result,
    received_paise = v_received,
    marked_at = case when p_result is not null then now() end,
    marked_by = case when p_result is not null then auth.uid() end
  where id = p_promise_id;
  insert into public.audit_log (org_id, actor_id, action, details)
  values (v_promise.org_id, auth.uid(), 'promise_marked',
    jsonb_build_object('promise_id', p_promise_id, 'from', v_promise.result,
                       'to', p_result, 'received_paise', v_received));
  return jsonb_build_object('saved', true);
end $$;

-- ------------------------------------------------------ promise disputes

create function public.dispute_promise(
  p_promise_id uuid, p_reason public.dispute_reason, p_details text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_promise public.promises;
begin
  if private.my_role() is distinct from 'borrower' then
    raise exception 'Only borrowers can dispute a promise' using errcode = '42501';
  end if;
  if p_reason is null or p_reason not in ('did_not_happen', 'wrong_details', 'other') then
    raise exception 'This reason does not apply to a promise';
  end if;
  select p.* into v_promise
  from public.promises p
  join public.loans l on l.id = p.loan_id
  join public.borrowers b on b.id = l.borrower_id
  where p.id = p_promise_id and b.user_id = auth.uid();
  if not found then
    raise exception 'Promise not found' using errcode = '42501';
  end if;

  insert into public.contact_disputes
    (contact_attempt_id, promise_id, org_id, raised_by, reason, details)
  values (v_promise.contact_attempt_id, p_promise_id, v_promise.org_id, auth.uid(),
          p_reason, nullif(btrim(p_details, E' \t\r\n'), ''))
  on conflict (promise_id) do nothing;
  if not found then
    return jsonb_build_object('disputed', false, 'reason', 'already_disputed');
  end if;
  insert into public.audit_log (org_id, actor_id, action, details)
  values (v_promise.org_id, auth.uid(), 'promise_disputed',
    jsonb_build_object('promise_id', p_promise_id, 'reason', p_reason));
  return jsonb_build_object('disputed', true);
end $$;

create function public.my_promises()
returns table (
  promise_id uuid,
  promised_on date,
  amount_paise bigint,
  recorded_at timestamptz,
  result public.promise_result,
  received_paise bigint,
  agent_name text,
  lender_name text,
  loan_number text,
  dispute_reason public.dispute_reason,
  dispute_details text,
  disputed_at timestamptz,
  dispute_status public.dispute_status,
  dispute_reply text,
  dispute_replied_at timestamptz,
  dispute_resolved_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id, p.promised_on, p.amount_paise, p.created_at, p.result,
         p.received_paise, a.full_name, o.name, l.loan_number,
         d.reason, d.details, d.created_at, d.status, d.reply,
         d.replied_at, d.resolved_at
  from public.promises p
  join public.loans l on l.id = p.loan_id
  join public.borrowers b on b.id = l.borrower_id
  join public.profiles a on a.id = p.agent_id
  join public.organizations o on o.id = p.org_id
  left join public.contact_disputes d on d.promise_id = p.id
  where b.user_id = auth.uid() and private.my_role() = 'borrower'
  order by p.promised_on desc, p.created_at desc
$$;

-- ---------------------- existing functions, now aware of promise disputes

create or replace function public.dispute_contact(
  p_attempt_id uuid, p_reason public.dispute_reason, p_details text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
begin
  if private.my_role() is distinct from 'borrower' then
    raise exception 'Only borrowers can dispute a contact' using errcode = '42501';
  end if;

  select a.org_id into v_org
  from public.contact_attempts a
  join public.loans l on l.id = a.loan_id
  join public.borrowers b on b.id = l.borrower_id
  where a.id = p_attempt_id and b.user_id = auth.uid();
  if not found then
    raise exception 'Contact not found' using errcode = '42501';
  end if;

  insert into public.contact_disputes
    (contact_attempt_id, org_id, raised_by, reason, details)
  values (p_attempt_id, v_org, auth.uid(), p_reason, nullif(trim(p_details), ''))
  on conflict (contact_attempt_id) where promise_id is null do nothing;
  if not found then
    return jsonb_build_object('disputed', false, 'reason', 'already_disputed');
  end if;

  insert into public.audit_log (org_id, actor_id, action, details)
  values (v_org, auth.uid(), 'contact_disputed',
    jsonb_build_object('attempt_id', p_attempt_id, 'reason', p_reason));
  return jsonb_build_object('disputed', true);
end $$;

create or replace function public.my_contact_log()
returns table (
  attempt_id uuid,
  started_at timestamptz,
  channel public.contact_channel,
  outcome public.contact_outcome,
  agent_name text,
  lender_name text,
  loan_number text,
  dispute_reason public.dispute_reason,
  dispute_details text,
  disputed_at timestamptz,
  dispute_status public.dispute_status,
  dispute_reply text,
  dispute_replied_at timestamptz,
  dispute_resolved_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.started_at, a.channel, a.outcome, p.full_name, o.name,
         l.loan_number, d.reason, d.details, d.created_at,
         d.status, d.reply, d.replied_at, d.resolved_at
  from public.contact_attempts a
  join public.loans l on l.id = a.loan_id
  join public.borrowers b on b.id = l.borrower_id
  join public.profiles p on p.id = a.agent_id
  join public.organizations o on o.id = a.org_id
  left join public.contact_disputes d
    on d.contact_attempt_id = a.id and d.promise_id is null
  where b.user_id = auth.uid() and private.my_role() = 'borrower'
  order by a.started_at desc
$$;

create or replace function public.recent_contacts(p_limit integer default 10)
returns table (
  id uuid,
  started_at timestamptz,
  channel public.contact_channel,
  outcome public.contact_outcome,
  borrower_name text,
  loan_number text,
  agent_name text,
  dispute_reason public.dispute_reason,
  dispute_status public.dispute_status)
language sql stable set search_path = '' as $$
  select a.id, a.started_at, a.channel, a.outcome, b.full_name,
         l.loan_number, p.full_name, d.reason, d.status
  from public.contact_attempts a
  join public.loans l on l.id = a.loan_id
  join public.borrowers b on b.id = l.borrower_id
  join public.profiles p on p.id = a.agent_id
  left join public.contact_disputes d
    on d.contact_attempt_id = a.id and d.promise_id is null
  where a.org_id = private.my_org()
  order by a.started_at desc
  limit least(p_limit, 100)
$$;

-- Gains two columns, so it is dropped and created again. No data is lost.
drop function public.lender_disputes(boolean, integer, integer);
create function public.lender_disputes(
  p_resolved boolean default false,
  p_limit integer default 25,
  p_offset integer default 0)
returns table (
  id uuid,
  created_at timestamptz,
  reason public.dispute_reason,
  details text,
  status public.dispute_status,
  reply text,
  replied_at timestamptz,
  resolved_at timestamptz,
  started_at timestamptz,
  channel public.contact_channel,
  outcome public.contact_outcome,
  borrower_name text,
  loan_number text,
  agent_name text,
  promised_on date,
  promise_amount_paise bigint,
  total_count bigint)
language sql stable set search_path = '' as $$
  select d.id, d.created_at, d.reason, d.details, d.status, d.reply,
         d.replied_at, d.resolved_at, a.started_at, a.channel, a.outcome,
         b.full_name, l.loan_number, p.full_name, pr.promised_on,
         pr.amount_paise, count(*) over ()
  from public.contact_disputes d
  join public.contact_attempts a on a.id = d.contact_attempt_id
  join public.loans l on l.id = a.loan_id
  join public.borrowers b on b.id = l.borrower_id
  join public.profiles p on p.id = a.agent_id
  left join public.promises pr on pr.id = d.promise_id
  where d.org_id = private.my_org()
    and (d.status = 'resolved') = p_resolved
  order by d.created_at desc, d.id
  limit least(p_limit, 100) offset p_offset
$$;

revoke execute on function
  public.record_outcome(uuid, public.contact_outcome, text, date, bigint),
  public.lender_promise_totals(),
  public.lender_promises(text[], integer, integer),
  public.agent_follow_ups(),
  public.mark_promise(uuid, public.promise_result, bigint),
  public.dispute_promise(uuid, public.dispute_reason, text),
  public.my_promises(),
  public.lender_disputes(boolean, integer, integer) from public, anon;
grant execute on function
  public.record_outcome(uuid, public.contact_outcome, text, date, bigint),
  public.lender_promise_totals(),
  public.lender_promises(text[], integer, integer),
  public.agent_follow_ups(),
  public.mark_promise(uuid, public.promise_result, bigint),
  public.dispute_promise(uuid, public.dispute_reason, text),
  public.my_promises(),
  public.lender_disputes(boolean, integer, integer) to authenticated;
