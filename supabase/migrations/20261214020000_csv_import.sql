-- CSV upload. The app checks each row; these functions save the good ones.

alter table public.loans
  add constraint overdue_within_outstanding check (overdue_paise <= outstanding_paise);

-- Which of these loan numbers does my lender already have? Runs with the
-- caller's own rights, so row-level security applies.
create function public.existing_loans(p_loan_numbers text[])
returns table (loan_number text, borrower_ref text)
language sql stable set search_path = '' as $$
  select l.loan_number, b.external_ref
  from public.loans l
  join public.borrowers b on b.id = l.borrower_id
  where l.org_id = private.my_org() and l.loan_number = any (p_loan_numbers)
$$;

-- Saves one upload. All of it succeeds or none of it does.
-- A repeated loan number updates the amounts and due date. The loan's
-- borrower, agent and status are never changed by an upload.
create function public.import_loans(p_filename text, p_rows jsonb, p_errors jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := private.my_org();
  v_import uuid;
  v_total integer;
  v_updated integer;
begin
  if private.my_role() is distinct from 'lender' then
    raise exception 'Only lenders can import loans' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array'
     or jsonb_typeof(p_errors) is distinct from 'array' then
    raise exception 'Rows and errors must be lists';
  end if;
  v_total := jsonb_array_length(p_rows);
  if v_total not between 1 and 1000 or jsonb_array_length(p_errors) > 1000 then
    raise exception 'An import must have 1 to 1000 rows';
  end if;

  -- One import at a time per lender.
  perform pg_advisory_xact_lock(hashtextextended('import:' || v_org::text, 0));

  if exists (
    select 1
    from jsonb_to_recordset(p_rows) as r (loan_number text, borrower_ref text)
    join public.loans l on l.org_id = v_org and l.loan_number = r.loan_number
    join public.borrowers b on b.id = l.borrower_id
    where b.external_ref is distinct from r.borrower_ref
  ) then
    raise exception 'A loan number already belongs to a different borrower';
  end if;

  select count(*) into v_updated
  from jsonb_to_recordset(p_rows) as r (loan_number text)
  join public.loans l on l.org_id = v_org and l.loan_number = r.loan_number;

  insert into public.csv_imports
    (org_id, uploaded_by, filename, rows_ok, rows_failed, errors)
  values (v_org, auth.uid(), left(p_filename, 200), v_total,
          jsonb_array_length(p_errors), p_errors)
  returning id into v_import;

  insert into public.borrowers (org_id, external_ref, full_name)
  select distinct on (r.borrower_ref) v_org, r.borrower_ref, r.borrower_name
  from jsonb_to_recordset(p_rows) as r (borrower_ref text, borrower_name text)
  order by r.borrower_ref
  on conflict (org_id, external_ref) do update set full_name = excluded.full_name;

  insert into public.borrower_phones (borrower_id, phone)
  select distinct on (b.id) b.id, r.phone
  from jsonb_to_recordset(p_rows) as r (borrower_ref text, phone text)
  join public.borrowers b on b.org_id = v_org and b.external_ref = r.borrower_ref
  order by b.id
  on conflict (borrower_id) do update set phone = excluded.phone;

  insert into public.loans (org_id, borrower_id, import_id, loan_number,
    principal_paise, outstanding_paise, overdue_paise, next_due_date)
  select v_org, b.id, v_import, r.loan_number,
    r.principal_paise, r.outstanding_paise, r.overdue_paise, r.next_due_date
  from jsonb_to_recordset(p_rows) as r (borrower_ref text, loan_number text,
    principal_paise bigint, outstanding_paise bigint, overdue_paise bigint,
    next_due_date date)
  join public.borrowers b on b.org_id = v_org and b.external_ref = r.borrower_ref
  on conflict (org_id, loan_number) do update set
    import_id = excluded.import_id,
    principal_paise = excluded.principal_paise,
    outstanding_paise = excluded.outstanding_paise,
    overdue_paise = excluded.overdue_paise,
    next_due_date = excluded.next_due_date;

  insert into public.audit_log (org_id, actor_id, action, details)
  values (v_org, auth.uid(), 'csv_imported', jsonb_build_object(
    'import_id', v_import, 'created', v_total - v_updated, 'updated', v_updated,
    'skipped', jsonb_array_length(p_errors)));

  return jsonb_build_object('created', v_total - v_updated, 'updated', v_updated,
    'skipped', jsonb_array_length(p_errors));
end $$;

revoke execute on function public.existing_loans(text[]),
  public.import_loans(text, jsonb, jsonb) from public, anon;
grant execute on function public.existing_loans(text[]),
  public.import_loans(text, jsonb, jsonb) to authenticated;
