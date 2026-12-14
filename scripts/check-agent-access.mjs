// Signs in to the real project as the test agent and looks for disputes and
// lender replies everywhere an agent can reach: tables, joins, functions and,
// if the app is running, its pages. Changes no loans, contacts or disputes.
// To know what a leak would look like, it first reads them as the test lender.
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'

const {
  NEXT_PUBLIC_SUPABASE_URL: url,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
  TEST_USER_PASSWORD: password,
  APP_URL: app = 'http://localhost:3000',
} = process.env
if (!url || !key || !password) {
  console.error('Fill in .env.local first.')
  process.exit(1)
}

let failed = 0
let missed = 0
function report(ok, name, detail = '') {
  if (!ok) failed++
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `: ${detail}`}`)
}

async function signIn(role, client) {
  const { data, error } = await client.auth.signInWithPassword({ email: `${role}@duezy.test`, password })
  if (error) throw new Error(`Signing in as the ${role}: ${error.message}`)
  return data.user
}
const plain = () => createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

try {
  const lender = plain()
  await signIn('lender', lender)
  const known = await lender.from('contact_disputes').select('*')
  if (known.error) throw new Error(`Reading disputes as the lender: ${known.error.message}`)
  if (!known.data.some((dispute) => dispute.reply)) {
    throw new Error('There is no dispute with a reply yet, so this check would prove nothing. File one as the borrower and reply as the lender first.')
  }
  const secrets = known.data.flatMap(({ id, details, reply }) => [id, details, reply]).filter((text) => text?.length > 5)
  console.log(`Looking for ${known.data.length} real dispute(s) as the agent.`)

  // The same sign-in the app uses. It also gives the cookies for the pages.
  const jar = new Map()
  const agent = createServerClient(url, key, { cookies: {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: (list) => list.forEach(({ name, value }) => (value ? jar.set(name, value) : jar.delete(name))),
  } })
  const me = await signIn('agent', agent)

  // Text from a dispute anywhere is a leak, and so is any filled-in dispute field.
  const inspect = (name, text) => {
    const found = secrets.find((secret) => text.includes(secret))
      ?? text.match(/"dispute_(reason|status|details|reply)":\s*"[^"]*"/)?.[0]
    report(!found, name, `found ${found}`)
  }

  // Something that does not exist yet has not been tested, so say so.
  const absent = (name, { error }) => {
    if (!['PGRST202', 'PGRST205'].includes(error?.code)) return false
    missed++
    console.log(`SKIP ${name}: not in this project yet. Run the newest migration.`)
    return true
  }

  const tables = ['organizations', 'profiles', 'csv_imports', 'borrowers', 'borrower_phones', 'loans',
    'contact_attempts', 'caller_codes', 'audit_log', 'contact_disputes', 'promises', 'loan_pauses']
  for (const table of tables) {
    const result = await agent.from(table).select('*')
    if (absent(`table ${table}`, result)) continue
    inspect(`table ${table}`, JSON.stringify(result))
    if (['contact_disputes', 'audit_log', 'loan_pauses', 'borrower_phones', 'caller_codes'].includes(table)) {
      report(!result.data?.length, `table ${table} gives no rows`, `${result.data?.length} rows`)
    }
  }
  const counted = await agent.from('contact_disputes').select('id', { count: 'exact', head: true })
  report(!counted.count, 'disputes cannot be counted', counted.count)
  for (const [table, columns] of [
    ['contact_attempts', 'id, contact_disputes!inner(*)'],
    ['promises', 'id, contact_disputes!inner(*)'],
    ['organizations', 'id, contact_disputes!inner(*)'],
  ]) {
    const { data } = await agent.from(table).select(columns)
    report(!data?.length, `disputes cannot be joined from ${table}`, JSON.stringify(data))
  }

  // Where a function could change something, the values make that impossible
  // even if access were wrongly allowed. start_contact is left out because it
  // would log a contact; npm run test:db covers it.
  const { id: dispute, contact_attempt_id: attempt } = known.data.find(({ reply }) => reply)
  const missing = '00000000-0000-4000-8000-000000000000'
  const states = ['today', 'upcoming', 'to_confirm', 'kept', 'partly_kept', 'broken']
  const { data: loans } = await agent.from('loans').select('id')
  const reads = [
    ['lender_disputes', {}], ['lender_disputes', { p_resolved: true }],
    ['recent_contacts', { p_limit: 100 }], ['my_contact_log', {}], ['my_promises', {}],
    ['lender_loans', { p_limit: 100 }], ['lender_summary', {}], ['lender_promise_totals', {}],
    ['lender_promises', { p_states: states }], ['agent_follow_ups', {}],
    ['existing_loans', { p_loan_numbers: ['DEMO-1001', 'DEMO-1002'] }],
    ['lender_pause_reasons', { p_loan_ids: loans.map(({ id }) => id) }],
  ]
  for (const [name, values] of reads) {
    const result = await agent.rpc(name, values)
    if (!absent(`function ${name}`, result)) inspect(`function ${name}`, JSON.stringify(result))
  }
  for (const [name, real, fake] of [
    ['answer_dispute', { p_dispute_id: dispute }, { p_dispute_id: missing }],
    ['dispute_contact', { p_attempt_id: attempt, p_reason: 'other' }, { p_attempt_id: missing, p_reason: 'other' }],
  ]) {
    const a = await agent.rpc(name, real)
    const b = await agent.rpc(name, fake)
    report(a.error?.code === '42501' && JSON.stringify(a.error) === JSON.stringify(b.error),
      `function ${name} refuses a real id and a made-up id the same way`, JSON.stringify([a, b]))
  }

  let running = true
  try { await fetch(`${app}/login`) } catch { running = false }
  if (!running) {
    missed++
    console.log(`SKIP pages: the app is not running at ${app}. Run npm run dev, then try again.`)
  } else {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join('; ')
    const paths = ['/agent', '/lender', '/lender/disputes', '/lender/disputes?show=resolved', '/borrower', '/admin',
      ...loans.map(({ id }) => `/agent/loans/${id}`)]
    for (const path of paths) {
      // The HTML also holds the data sent to the browser's scripts.
      const response = await fetch(app + path, { headers: { cookie }, redirect: 'manual' })
      const body = await response.text()
      inspect(`page ${path}, status ${response.status}`, body)
      if (path === '/agent') {
        const { data } = await agent.from('profiles').select('full_name').eq('id', me.id).single()
        report(response.status === 200 && body.includes(data.full_name), 'the app accepted the agent session', response.status)
      }
    }
  }
  if (failed) console.log(`${failed} problem(s) found.`)
  else console.log(`No disputes or lender replies reached the agent.${missed ? ` ${missed} check(s) were skipped.` : ''}`)
} catch (error) {
  console.error(error.message)
  failed++
}
process.exitCode = failed ? 1 : 0
