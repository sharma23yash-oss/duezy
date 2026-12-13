-- Lender dashboard. The three read functions run with the caller's own
-- rights, so row-level security decides what they can return.

-- Totals leave out closed loans.
create function public.lender_summary() returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'open_loans', count(*),
    'overdue_loans', count(*) filter (where l.overdue_paise > 0),
    'unassigned_loans', count(*) filter (where l.assigned_agent_id is null),
    'outstanding_paise', coalesce(sum(l.outstanding_paise), 0),
    'overdue_paise', coalesce(sum(l.overdue_paise), 0))
  from public.loans l
  where l.org_id = private.my_org() and l.status <> 'closed'
$$;

create function public.lender_loans(
  p_search text default '',
  p_status public.loan_status default null,
  p_agent_id uuid default null,
  p_unassigned boolean default false,
  p_overdue boolean default false,
  p_limit integer default 25,
  p_offset integer default 0)
returns table (
  id uuid,
  loan_number text,
  borrower_name text,
  outstanding_paise bigint,
  overdue_paise bigint,
  next_due_date date,
  status public.loan_status,
  agent_name text,
  total_count bigint)
language sql stable set search_path = '' as $$
  select l.id, l.loan_number, b.full_name, l.outstanding_paise, l.overdue_paise,
         l.next_due_date, l.status, p.full_name, count(*) over ()
  from public.loans l
  join public.borrowers b on b.id = l.borrower_id
  left join public.profiles p on p.id = l.assigned_agent_id
  where l.org_id = private.my_org()
    and (strpos(lower(b.full_name), lower(p_search)) > 0
         or strpos(lower(l.loan_number), lower(p_search)) > 0)
    and (p_status is null or l.status = p_status)
    and (p_agent_id is null or l.assigned_agent_id = p_agent_id)
    and (not p_unassigned or l.assigned_agent_id is null)
    and (not p_overdue or l.overdue_paise > 0)
  order by l.overdue_paise desc, l.loan_number
  limit least(p_limit, 100) offset p_offset
$$;

create function public.recent_contacts(p_limit integer default 10)
returns table (
  id uuid,
  started_at timestamptz,
  channel public.contact_channel,
  outcome public.contact_outcome,
  borrower_name text,
  loan_number text,
  agent_name text,
  dispute_reason public.dispute_reason)
language sql stable set search_path = '' as $$
  select a.id, a.started_at, a.channel, a.outcome, b.full_name,
         l.loan_number, p.full_name, d.reason
  from public.contact_attempts a
  join public.loans l on l.id = a.loan_id
  join public.borrowers b on b.id = l.borrower_id
  join public.profiles p on p.id = a.agent_id
  left join public.contact_disputes d on d.contact_attempt_id = a.id
  where a.org_id = private.my_org()
  order by a.started_at desc
  limit least(p_limit, 100)
$$;

-- Assigning a loan lets an agent see that borrower, so it goes through one
-- function that checks the agent and keeps a record. A null agent unassigns.
create function public.assign_loans(p_loan_ids uuid[], p_agent_id uuid)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := private.my_org();
  v_changed uuid[];
begin
  if private.my_role() is distinct from 'lender' then
    raise exception 'Only lenders can assign loans' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_loan_ids), 0) not between 1 and 100 then
    raise exception 'Choose 1 to 100 loans';
  end if;
  if p_agent_id is not null and not exists (
    select 1 from public.profiles
    where id = p_agent_id and org_id = v_org and role = 'agent' and active
  ) then
    raise exception 'Agent not found' using errcode = '42501';
  end if;

  with changed as (
    update public.loans set assigned_agent_id = p_agent_id
    where id = any (p_loan_ids) and org_id = v_org and status <> 'closed'
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_changed from changed;

  if cardinality(v_changed) > 0 then
    insert into public.audit_log (org_id, actor_id, action, details)
    values (v_org, auth.uid(), 'loans_assigned',
      jsonb_build_object('agent_id', p_agent_id, 'loan_ids', v_changed));
  end if;
  return cardinality(v_changed);
end $$;

-- From now on the function above is the only way to change a loan's agent.
revoke update (assigned_agent_id) on public.loans from authenticated;

revoke execute on function public.lender_summary(),
  public.lender_loans(text, public.loan_status, uuid, boolean, boolean, integer, integer),
  public.recent_contacts(integer),
  public.assign_loans(uuid[], uuid) from public, anon;
grant execute on function public.lender_summary(),
  public.lender_loans(text, public.loan_status, uuid, boolean, boolean, integer, integer),
  public.recent_contacts(integer),
  public.assign_loans(uuid[], uuid) to authenticated;
