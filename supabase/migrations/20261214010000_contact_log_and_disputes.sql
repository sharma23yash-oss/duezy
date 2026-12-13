-- Borrowers can see every contact attempt on their own loans and dispute one.
-- Agents are not shown disputes, so a borrower can report one safely.

create type public.dispute_reason as enum
  ('did_not_happen', 'too_frequent', 'abusive', 'wrong_details', 'other');

create table public.contact_disputes (
  id uuid primary key default gen_random_uuid(),
  contact_attempt_id uuid not null unique references public.contact_attempts (id),
  org_id uuid not null references public.organizations (id),
  raised_by uuid not null references public.profiles (id),
  reason public.dispute_reason not null,
  details text check (length(details) <= 1000),
  created_at timestamptz not null default now()
);
create index on public.contact_disputes (org_id, created_at desc);
create index on public.contact_disputes (raised_by);

-- A function rather than a table policy, because the table also holds the
-- agent's private notes, which borrowers must not see.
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
  disputed_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.started_at, a.channel, a.outcome, p.full_name, o.name,
         l.loan_number, d.reason, d.details, d.created_at
  from public.contact_attempts a
  join public.loans l on l.id = a.loan_id
  join public.borrowers b on b.id = l.borrower_id
  join public.profiles p on p.id = a.agent_id
  join public.organizations o on o.id = a.org_id
  left join public.contact_disputes d on d.contact_attempt_id = a.id
  where b.user_id = auth.uid() and private.my_role() = 'borrower'
  order by a.started_at desc
$$;

-- One dispute per contact. It cannot be edited or withdrawn in v1.
create function public.dispute_contact(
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
  on conflict (contact_attempt_id) do nothing;
  if not found then
    return jsonb_build_object('disputed', false, 'reason', 'already_disputed');
  end if;

  insert into public.audit_log (org_id, actor_id, action, details)
  values (v_org, auth.uid(), 'contact_disputed',
    jsonb_build_object('attempt_id', p_attempt_id, 'reason', p_reason));
  return jsonb_build_object('disputed', true);
end $$;

alter table public.contact_disputes enable row level security;
create policy dispute_read on public.contact_disputes for select to authenticated using (
  (select private.my_role()) = 'admin'
  or ((select private.my_role()) = 'lender' and org_id = (select private.my_org())));

revoke all on public.contact_disputes from anon, authenticated;
grant select on public.contact_disputes to authenticated;
grant all on public.contact_disputes to service_role;

revoke execute on function public.my_contact_log(),
  public.dispute_contact(uuid, public.dispute_reason, text) from public, anon;
grant execute on function public.my_contact_log(),
  public.dispute_contact(uuid, public.dispute_reason, text) to authenticated;
