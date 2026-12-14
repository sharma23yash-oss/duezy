// Signs in as the test agent and starts one made-up contact on DEMO-1001,
// following the same rules as the app. Nobody is really called.
import { createClient } from '@supabase/supabase-js'

const {
  NEXT_PUBLIC_SUPABASE_URL: url,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
  TEST_USER_PASSWORD: password,
} = process.env
if (!url || !key || !password) {
  console.error('Fill in .env.local first.')
  process.exit(1)
}

const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })

function check({ data, error }, step) {
  if (error) throw new Error(`${step}: ${error.message}`)
  return data
}

try {
  check(await db.auth.signInWithPassword({ email: 'agent@duezy.test', password }), 'Signing in as the agent')
  const [loan] = check(await db.from('loans').select('id').eq('loan_number', 'DEMO-1001'), 'Finding the loan')
  if (!loan) throw new Error('DEMO-1001 is not assigned to Test Agent. Assign it on the dashboard, then try again.')

  const contact = check(await db.rpc('start_contact', { p_loan_id: loan.id, p_channel: 'call' }), 'Starting the contact')
  if (contact.allowed) {
    check(
      await db.rpc('record_outcome', {
        p_attempt_id: contact.attempt_id, p_outcome: 'spoke', p_notes: 'Made-up test contact',
      }),
      'Saving the outcome',
    )
    console.log('Contact allowed and logged. Refresh the lender dashboard to see it.')
  } else if (contact.reason === 'outside_hours') {
    console.log('Contact refused: it is outside 8 am to 7 pm IST. The block works. Try again during those hours.')
  } else if (contact.reason === 'loan_not_active') {
    console.log('Contact refused: the loan is paused or closed. On the dashboard, resume it or reply to its dispute, then try again.')
  } else if (contact.reason === 'daily_limit' || contact.reason === 'weekly_limit') {
    console.log(`Contact refused: the ${contact.reason === 'daily_limit' ? 'daily' : 'weekly'} contact limit is reached. The limit works.`)
  } else {
    console.log(`Contact refused: ${contact.reason}`)
  }
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
