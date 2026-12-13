-- Duezy v1 schema. Made-up data only.
-- Rules of thumb:
--   * Every table has row-level security on. No policy means no access.
--   * Money is stored in paise (1 rupee = 100 paise) as whole numbers.
--   * Sensitive actions go through functions, never direct table writes.

create schema if not exists private;
revoke all on schema private from public;

create type public.user_role as enum ('admin', 'lender', 'agent', 'borrower');
create type public.loan_status as enum ('active', 'paused', 'closed');
create type public.contact_channel as enum ('call', 'sms', 'whatsapp', 'visit');
create type public.contact_outcome as enum
  ('pending', 'no_answer', 'spoke', 'promised_to_pay', 'disputed', 'wrong_number');

-- ---------------------------------------------------------------- tables

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  support_phone text,
  created_at timestamptz not null default now()
);

-- One row per login. Admins and borrowers belong to no single lender.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null,
  org_id uuid references public.organizations (id),
  full_name text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, org_id),
  check ((role in ('lender', 'agent')) = (org_id is not null))
);

create table public.csv_imports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  uploaded_by uuid not null references public.profiles (id),
  filename text not null,
  rows_ok integer not null default 0,
  rows_failed integer not null default 0,
  errors jsonb not null default '[]',
  created_at timestamptz not null default now(),
  unique (id, org_id)
);

-- user_id is set only when the borrower has a Duezy login.
create table public.borrowers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  user_id uuid references public.profiles (id) on delete set null,
  external_ref text not null,
  full_name text not null,
  created_at timestamptz not null default now(),
  unique (org_id, external_ref),
  unique (id, org_id)
);

-- Kept apart from borrowers so nobody can read a number directly.
-- start_contact() is the only way to obtain one.
create table public.borrower_phones (
  borrower_id uuid primary key references public.borrowers (id) on delete cascade,
  phone text not null check (phone ~ '^\+91[0-9]{10}$')
);

-- The two-column foreign keys stop one lender's loan pointing at
-- another lender's borrower, agent or import.
create table public.loans (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id),
  borrower_id uuid not null,
  import_id uuid,
  assigned_agent_id uuid,
  loan_number text not null,
  principal_paise bigint not null check (principal_paise > 0),
  outstanding_paise bigint not null check (outstanding_paise >= 0),
  overdue_paise bigint not null default 0 check (overdue_paise >= 0),
  next_due_date date,
  status public.loan_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, loan_number),
  unique (id, org_id),
  foreign key (borrower_id, org_id) references public.borrowers (id, org_id),
  foreign key (import_id, org_id) references public.csv_imports (id, org_id),
  foreign key (assigned_agent_id, org_id) references public.profiles (id, org_id)
    on delete set null (assigned_agent_id)
);

create table public.contact_attempts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  loan_id uuid not null,
  agent_id uuid not null references public.profiles (id),
  channel public.contact_channel not null,
  started_at timestamptz not null,
  outcome public.contact_outcome not null default 'pending',
  notes text check (length(notes) <= 1000),
  foreign key (loan_id, org_id) references public.loans (id, org_id)
);

-- Only a hash of each code is stored. No client can read this table.
create table public.caller_codes (
  id uuid primary key default gen_random_uuid(),
  contact_attempt_id uuid not null unique
    references public.contact_attempts (id) on delete cascade,
  code_hash bytea not null,
  expires_at timestamptz not null,
  used_at timestamptz
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid references public.organizations (id),
  actor_id uuid,
  action text not null,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create index on public.profiles (org_id);
create index on public.csv_imports (org_id, created_at desc);
create index on public.borrowers (user_id);
create index on public.loans (borrower_id);
create index on public.loans (assigned_agent_id);
create index on public.contact_attempts (org_id, started_at desc);
create index on public.contact_attempts (loan_id);
create index on public.contact_attempts (agent_id);
create index on public.audit_log (org_id, created_at desc);
create index on public.audit_log (actor_id, action, created_at desc);

-- ------------------------------------------- helpers used by the policies
-- security definer lets these look up access without policies calling
-- each other in a loop. They only answer questions about the caller.

create function private.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = auth.uid() and active
$$;

create function private.my_org() returns uuid
language sql stable security definer set search_path = '' as $$
  select org_id from public.profiles where id = auth.uid() and active
$$;

create function private.is_my_borrower_record(p_borrower_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_role() = 'borrower' and exists (
    select 1 from public.borrowers
    where id = p_borrower_id and user_id = auth.uid())
$$;

create function private.is_assigned_to_me(p_borrower_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_role() = 'agent' and exists (
    select 1 from public.loans
    where borrower_id = p_borrower_id and assigned_agent_id = auth.uid())
$$;

create function private.is_my_lender(p_org_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_role() = 'borrower' and exists (
    select 1 from public.borrowers
    where org_id = p_org_id and user_id = auth.uid())
$$;

-- ---------------------------------------------------- contact-hours block

-- Single source of "now", so tests can replace it. Uses the database
-- clock, never the time on the agent's device.
create function private.current_ts() returns timestamptz
language sql volatile set search_path = '' as $$ select clock_timestamp() $$;

-- 8:00:00 am is allowed. 7:00:00 pm is not.
create function public.is_contact_allowed(p_at timestamptz) returns boolean
language sql stable set search_path = '' as $$
  select (p_at at time zone 'Asia/Kolkata')::time >= time '08:00'
     and (p_at at time zone 'Asia/Kolkata')::time <  time '19:00'
$$;

-- Second layer: even server code holding the secret key cannot record a
-- contact outside hours, or fake the time of one.
create function private.enforce_contact_hours() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.started_at := old.started_at;
    return new;
  end if;
  new.started_at := private.current_ts();
  if not public.is_contact_allowed(new.started_at) then
    raise exception 'Contact is allowed only from 8 am to 7 pm IST';
  end if;
  return new;
end $$;

create trigger enforce_contact_hours
before insert or update on public.contact_attempts
for each row execute function private.enforce_contact_hours();

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger touch_updated_at before update on public.loans
for each row execute function private.touch_updated_at();

-- The only way to contact a borrower. Checks the caller, the loan and the
-- clock, logs the attempt, then returns the phone number and a fresh code.
create function public.start_contact(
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

-- The borrower types in the code the caller read out. A match shows who is
-- calling. Five wrong codes in 15 minutes pauses checking.
create function public.verify_caller(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz;
  v_hit record;
begin
  if private.my_role() is distinct from 'borrower' then
    raise exception 'Only borrowers can verify a caller' using errcode = '42501';
  end if;

  -- One check at a time per borrower, so parallel guesses are all counted.
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 0));
  v_now := private.current_ts();

  if (select count(*) from public.audit_log
      where actor_id = auth.uid() and action = 'caller_code_failed'
        and created_at > v_now - interval '15 minutes') >= 5 then
    return jsonb_build_object('verified', false, 'reason', 'too_many_attempts');
  end if;

  select c.id, p.full_name as agent_name, o.name as lender_name, l.loan_number
  into v_hit
  from public.caller_codes c
  join public.contact_attempts a on a.id = c.contact_attempt_id
  join public.loans l on l.id = a.loan_id
  join public.borrowers b on b.id = l.borrower_id
  join public.profiles p on p.id = a.agent_id
  join public.organizations o on o.id = a.org_id
  where b.user_id = auth.uid() and c.used_at is null and c.expires_at > v_now
    and c.code_hash = sha256(convert_to(c.id::text || p_code, 'UTF8'))
  limit 1
  for update of c;

  if not found then
    insert into public.audit_log (actor_id, action, created_at)
    values (auth.uid(), 'caller_code_failed', v_now);
    return jsonb_build_object('verified', false, 'reason', 'no_match');
  end if;

  update public.caller_codes set used_at = v_now where id = v_hit.id;
  return jsonb_build_object('verified', true, 'agent_name', v_hit.agent_name,
    'lender_name', v_hit.lender_name, 'loan_number', v_hit.loan_number);
end $$;

-- ----------------------------------------------------- row-level security

alter table public.organizations enable row level security;
alter table public.profiles enable row level security;
alter table public.csv_imports enable row level security;
alter table public.borrowers enable row level security;
alter table public.borrower_phones enable row level security;
alter table public.loans enable row level security;
alter table public.contact_attempts enable row level security;
alter table public.caller_codes enable row level security;
alter table public.audit_log enable row level security;

-- organizations: admin manages all; everyone else sees their own lender(s)
create policy org_read on public.organizations for select to authenticated using (
  (select private.my_role()) = 'admin'
  or id = (select private.my_org())
  or private.is_my_lender(id));
create policy org_admin_insert on public.organizations for insert to authenticated
  with check ((select private.my_role()) = 'admin');
create policy org_admin_update on public.organizations for update to authenticated
  using ((select private.my_role()) = 'admin')
  with check ((select private.my_role()) = 'admin');

-- profiles: yourself, plus your team if you are a lender, or all if admin.
-- No write policy: accounts are created by admin-only server code, so
-- nobody can change their own role.
create policy profile_read on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or (select private.my_role()) = 'admin'
  or ((select private.my_role()) = 'lender' and org_id = (select private.my_org())));

create policy import_read on public.csv_imports for select to authenticated using (
  (select private.my_role()) = 'lender' and org_id = (select private.my_org()));

-- borrowers and loans: admin is deliberately left out
create policy borrower_read on public.borrowers for select to authenticated using (
  ((select private.my_role()) = 'lender' and org_id = (select private.my_org()))
  or private.is_assigned_to_me(id)
  or ((select private.my_role()) = 'borrower' and user_id = (select auth.uid())));

create policy loan_read on public.loans for select to authenticated using (
  ((select private.my_role()) = 'lender' and org_id = (select private.my_org()))
  or ((select private.my_role()) = 'agent' and assigned_agent_id = (select auth.uid()))
  or private.is_my_borrower_record(borrower_id));
create policy loan_lender_update on public.loans for update to authenticated
  using ((select private.my_role()) = 'lender' and org_id = (select private.my_org()))
  with check ((select private.my_role()) = 'lender' and org_id = (select private.my_org()));

create policy contact_read on public.contact_attempts for select to authenticated using (
  (select private.my_role()) = 'admin'
  or ((select private.my_role()) = 'lender' and org_id = (select private.my_org()))
  or ((select private.my_role()) = 'agent' and agent_id = (select auth.uid())));
create policy contact_agent_update on public.contact_attempts for update to authenticated
  using ((select private.my_role()) = 'agent' and agent_id = (select auth.uid()))
  with check ((select private.my_role()) = 'agent' and agent_id = (select auth.uid()));

create policy audit_read on public.audit_log for select to authenticated using (
  (select private.my_role()) = 'admin'
  or ((select private.my_role()) = 'lender' and org_id = (select private.my_org())));

-- borrower_phones and caller_codes: no policies on purpose (no access).

-- ---------------------------------------------------------------- grants
-- Policies choose the rows; grants choose the actions and columns.

revoke all on all tables in schema public from anon, authenticated;
grant select on public.organizations, public.profiles, public.csv_imports,
  public.borrowers, public.loans, public.contact_attempts, public.audit_log
  to authenticated;
grant insert (name, support_phone), update (name, support_phone)
  on public.organizations to authenticated;
grant update (assigned_agent_id, status) on public.loans to authenticated;
grant update (outcome, notes) on public.contact_attempts to authenticated;
grant all on all tables in schema public to service_role;
grant usage on all sequences in schema public to service_role;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.is_contact_allowed(timestamptz),
  public.start_contact(uuid, public.contact_channel),
  public.verify_caller(text) to authenticated;
grant execute on function public.is_contact_allowed(timestamptz) to service_role;

revoke execute on all functions in schema private from public;
grant usage on schema private to authenticated, service_role;
grant execute on function private.my_role(), private.my_org(),
  private.is_my_borrower_record(uuid), private.is_assigned_to_me(uuid),
  private.is_my_lender(uuid) to authenticated;
grant execute on function private.current_ts() to service_role;
