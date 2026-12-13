// Creates one test login per role plus a few made-up loans.
// Safe to run again: it updates what is already there.
import { createClient } from '@supabase/supabase-js'

const { NEXT_PUBLIC_SUPABASE_URL: url, SUPABASE_SECRET_KEY: key, TEST_USER_PASSWORD: password } = process.env
if (!url || !key || !password) {
  console.error('Fill in NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY and TEST_USER_PASSWORD in .env.local first.')
  process.exit(1)
}
if (password.length < 12) {
  console.error('TEST_USER_PASSWORD must be at least 12 characters.')
  process.exit(1)
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

function check({ data, error }, step) {
  if (error) throw new Error(`${step}: ${error.message}`)
  return data
}
const save = async (table, rows, onConflict = 'id') =>
  check(await db.from(table).upsert(rows, { onConflict }).select(), `Saving ${table}`)

const SHAKTI = '11111111-1111-4111-8111-111111111111'
const NILGIRI = '22222222-2222-4222-8222-222222222222'

async function login(email) {
  const created = await db.auth.admin.createUser({ email, password, email_confirm: true })
  if (!created.error) return created.data.user.id
  if (created.error.code !== 'email_exists') throw new Error(`Creating ${email}: ${created.error.message}`)

  const { users } = check(await db.auth.admin.listUsers({ perPage: 1000 }), 'Listing users')
  const id = users.find((user) => user.email === email)?.id
  if (!id) throw new Error(`${email} exists but was not found`)
  check(await db.auth.admin.updateUserById(id, { password }), `Updating ${email}`)
  return id
}

try {
  await save('organizations', [
    { id: SHAKTI, name: 'Shakti Demo Finance' },
    { id: NILGIRI, name: 'Nilgiri Demo Credit' },
  ])

  const people = [
    { email: 'admin@duezy.test', role: 'admin', org_id: null, full_name: 'Test Admin' },
    { email: 'lender@duezy.test', role: 'lender', org_id: SHAKTI, full_name: 'Test Lender' },
    { email: 'agent@duezy.test', role: 'agent', org_id: SHAKTI, full_name: 'Test Agent' },
    { email: 'borrower@duezy.test', role: 'borrower', org_id: null, full_name: 'Test Borrower' },
  ]
  const ids = {}
  for (const { email, ...profile } of people) {
    ids[profile.role] = await login(email)
    await save('profiles', [{ id: ids[profile.role], active: true, ...profile }])
  }

  const borrowers = await save('borrowers', [
    { org_id: SHAKTI, external_ref: 'DEMO-B1', full_name: 'Test Borrower', user_id: ids.borrower },
    { org_id: SHAKTI, external_ref: 'DEMO-B2', full_name: 'Sample Person Two', user_id: null },
    { org_id: NILGIRI, external_ref: 'DEMO-B3', full_name: 'Sample Person Three', user_id: null },
  ], 'org_id,external_ref')
  const borrower = (ref) => borrowers.find((row) => row.external_ref === ref).id

  // Not real numbers: Indian mobile numbers never start with 0.
  await save('borrower_phones', [
    { borrower_id: borrower('DEMO-B1'), phone: '+910000000001' },
    { borrower_id: borrower('DEMO-B2'), phone: '+910000000002' },
    { borrower_id: borrower('DEMO-B3'), phone: '+910000000003' },
  ], 'borrower_id')

  const loan = (org_id, ref, loan_number, assigned_agent_id) => ({
    org_id, borrower_id: borrower(ref), loan_number, assigned_agent_id,
    principal_paise: 5000000, outstanding_paise: 3200000, overdue_paise: 450000,
    next_due_date: '2027-01-05',
  })
  await save('loans', [
    loan(SHAKTI, 'DEMO-B1', 'DEMO-1001', ids.agent),
    loan(SHAKTI, 'DEMO-B2', 'DEMO-1002', ids.agent),
    loan(SHAKTI, 'DEMO-B2', 'DEMO-1003', null),
    loan(NILGIRI, 'DEMO-B3', 'DEMO-2001', null),
  ], 'org_id,loan_number')

  console.log('Test logins ready (password is TEST_USER_PASSWORD from .env.local):')
  people.forEach(({ email }) => console.log(`  ${email}`))
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
