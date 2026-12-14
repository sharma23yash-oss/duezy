-- Lenders can read a dispute, reply to it once and mark it resolved.
-- Borrowers see the reply and the status. Agents still see nothing.

create type public.dispute_status as enum ('open', 'replied', 'resolved');

alter table public.contact_disputes
  add column reply text check (length(reply) between 1 and 1000),
  add column replied_at timestamptz,
  add column replied_by uuid references public.profiles (id),
  add column resolved_at timestamptz,
  add column resolved_by uuid references public.profiles (id),
  add check ((reply is null) = (replied_at is null)),
  -- A borrower is never told "resolved" without an explanation.
  add check (resolved_at is null or reply is not null);

-- Worked out from the columns above, so it can never disagree with them.
alter table public.contact_disputes
  add column status public.dispute_status not null generated always as (
    case when resolved_at is not null then 'resolved'::public.dispute_status
         when reply is not null then 'replied'::public.dispute_status
         else 'open'::public.dispute_status end) stored;

create index on public.contact_disputes (replied_by);
create index on public.contact_disputes (resolved_by);

-- Runs with the caller's own rights, so row-level security applies.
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
  total_count bigint)
language sql stable set search_path = '' as $$
  select d.id, d.created_at, d.reason, d.details, d.status, d.reply,
         d.replied_at, d.resolved_at, a.started_at, a.channel, a.outcome,
         b.full_name, l.loan_number, p.full_name, count(*) over ()
  from public.contact_disputes d
  join public.contact_attempts a on a.id = d.contact_attempt_id
  join public.loans l on l.id = a.loan_id
  join public.borrowers b on b.id = l.borrower_id
  join public.profiles p on p.id = a.agent_id
  where d.org_id = private.my_org()
    and (d.status = 'resolved') = p_resolved
  order by d.created_at desc, d.id
  limit least(p_limit, 100) offset p_offset
$$;

-- Replies, resolves, or does both at once. A reply cannot be changed after
-- sending, because the borrower may already have read it.
create function public.answer_dispute(
  p_dispute_id uuid, p_reply text default null, p_resolve boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_dispute public.contact_disputes;
  v_reply text := nullif(btrim(p_reply, E' \t\r\n'), '');
  v_resolve boolean := coalesce(p_resolve, false);
begin
  if private.my_role() is distinct from 'lender' then
    raise exception 'Only lenders can answer a dispute' using errcode = '42501';
  end if;

  -- Locking the dispute makes two simultaneous answers take turns.
  select * into v_dispute from public.contact_disputes
  where id = p_dispute_id and org_id = private.my_org()
  for update;
  if not found then
    raise exception 'Dispute not found' using errcode = '42501';
  end if;

  if v_dispute.resolved_at is not null then
    return jsonb_build_object('saved', false, 'reason', 'already_resolved');
  end if;
  if v_reply is not null and v_dispute.reply is not null then
    return jsonb_build_object('saved', false, 'reason', 'already_replied');
  end if;
  if v_reply is null and (v_dispute.reply is null or not v_resolve) then
    return jsonb_build_object('saved', false, 'reason', 'reply_needed');
  end if;

  update public.contact_disputes set
    reply = coalesce(v_reply, reply),
    replied_at = case when v_reply is null then replied_at else now() end,
    replied_by = case when v_reply is null then replied_by else auth.uid() end,
    resolved_at = case when v_resolve then now() end,
    resolved_by = case when v_resolve then auth.uid() end
  where id = p_dispute_id;

  insert into public.audit_log (org_id, actor_id, action, details)
  values (v_dispute.org_id, auth.uid(),
    case when v_resolve then 'dispute_resolved' else 'dispute_replied' end,
    jsonb_build_object('dispute_id', p_dispute_id, 'replied', v_reply is not null));
  return jsonb_build_object('saved', true);
end $$;

-- The two functions below gain columns. Postgres cannot change a function's
-- columns in place, so each is dropped and created again. No data is lost.

drop function public.my_contact_log();
create function public.my_contact_log()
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
  left join public.contact_disputes d on d.contact_attempt_id = a.id
  where b.user_id = auth.uid() and private.my_role() = 'borrower'
  order by a.started_at desc
$$;

drop function public.recent_contacts(integer);
create function public.recent_contacts(p_limit integer default 10)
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
  left join public.contact_disputes d on d.contact_attempt_id = a.id
  where a.org_id = private.my_org()
  order by a.started_at desc
  limit least(p_limit, 100)
$$;

revoke execute on function public.lender_disputes(boolean, integer, integer),
  public.answer_dispute(uuid, text, boolean),
  public.my_contact_log(),
  public.recent_contacts(integer) from public, anon;
grant execute on function public.lender_disputes(boolean, integer, integer),
  public.answer_dispute(uuid, text, boolean),
  public.my_contact_log(),
  public.recent_contacts(integer) to authenticated;
