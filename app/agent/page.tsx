import Form from 'next/form'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { TopBar } from '@/app/top-bar'
import { requireRole } from '@/lib/auth'
import { formatDate, formatPaise } from '@/lib/format'
import { STATUS } from '@/lib/labels'
import { createClient } from '@/lib/supabase/server'

export const metadata = { title: 'Assigned loans - Duezy' }

const PAGE_SIZE = 25

type Loan = {
  id: string
  loan_number: string
  borrower_name: string
  outstanding_paise: number
  overdue_paise: number
  next_due_date: string | null
  status: keyof typeof STATUS
  total_count: number
}

type FollowUp = {
  promise_id: string
  loan_id: string
  borrower_name: string
  loan_number: string
  loan_status: keyof typeof STATUS
  amount_paise: number
}

function linkTo(q: string, page: number) {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (page > 1) params.set('page', String(page))
  const query = params.toString()
  return query ? `/agent?${query}` : '/agent'
}

export default async function AgentPage({ searchParams }: PageProps<'/agent'>) {
  const profile = await requireRole('agent')
  const params = await searchParams
  const q = typeof params.q === 'string' ? params.q.trim().slice(0, 100) : ''
  const page = typeof params.page === 'string' && /^[1-9]\d{0,4}$/.test(params.page) ? Number(params.page) : 1

  // The same list function as the lender dashboard. For an agent, row-level
  // security narrows it to the loans assigned to them.
  const supabase = await createClient()
  const [loansResult, pendingResult, followUpsResult] = await Promise.all([
    supabase.rpc('lender_loans', { p_search: q, p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE }),
    supabase.from('contact_attempts').select('loan_id').eq('outcome', 'pending').returns<{ loan_id: string }[]>(),
    supabase.rpc('agent_follow_ups'),
  ])
  if (loansResult.error || pendingResult.error || followUpsResult.error) throw new Error('Could not load your loans')

  const loans = loansResult.data as Loan[]
  const followUps = followUpsResult.data as FollowUp[]
  if (!loans.length && page > 1) redirect(linkTo(q, 1))
  const needsOutcome = new Set(pendingResult.data.map((attempt) => attempt.loan_id))
  const total = loans[0]?.total_count ?? 0
  const first = (page - 1) * PAGE_SIZE + 1
  const last = first + loans.length - 1

  return (
    <>
      <TopBar />
      <main className="page narrow">
        <h1>Your work today</h1>
        <p className="muted">Signed in as {profile.full_name}.</p>

        <h2>Follow up today</h2>
        {followUps.length === 0 ? (
          <p className="muted">No borrower on your loans promised to pay today.</p>
        ) : (
          <ul className="rows">
            {followUps.map((followUp) => (
              <li className="loan" key={followUp.promise_id}>
                <div>
                  <Link href={`/agent/loans/${followUp.loan_id}`}>{followUp.borrower_name}</Link>
                  <div className="muted">{followUp.loan_number}</div>
                  {followUp.loan_status !== 'active' && <div>{STATUS[followUp.loan_status]}</div>}
                </div>
                <div className="num"><strong>{formatPaise(followUp.amount_paise)}</strong> promised today</div>
              </li>
            ))}
          </ul>
        )}

        <h2>Assigned loans</h2>
        <p className="muted">Largest overdue amount first.</p>

        <Form className="filters" action="/agent" key={q}>
          <label>
            Borrower or loan number
            <input name="q" type="search" defaultValue={q} maxLength={100} />
          </label>
          <button>Search</button>
          {q && <Link href="/agent">Clear search</Link>}
        </Form>

        {loans.length === 0 ? (
          <p className="notice">{q ? 'No assigned loans match this search.' : 'No loans are assigned to you yet.'}</p>
        ) : (
          <>
            <ul className="rows">
              {loans.map((loan) => (
                <li className="loan" key={loan.id}>
                  <div>
                    <Link href={`/agent/loans/${loan.id}`}>{loan.borrower_name}</Link>
                    <div className="muted">
                      {loan.loan_number}
                      {loan.next_due_date && `, due ${formatDate(loan.next_due_date)}`}
                    </div>
                    {loan.status !== 'active' && <div>{STATUS[loan.status]}</div>}
                    {needsOutcome.has(loan.id) && <strong className="error">Outcome needed</strong>}
                  </div>
                  <div className="num">
                    <strong>{formatPaise(loan.overdue_paise)}</strong> overdue
                    <div className="muted">of {formatPaise(loan.outstanding_paise)}</div>
                  </div>
                </li>
              ))}
            </ul>
            <nav className="pager" aria-label="Loan pages">
              <span>{`Showing ${first} to ${last} of ${total}`}</span>
              {page > 1 && <Link href={linkTo(q, page - 1)}>Previous</Link>}
              {last < total && <Link href={linkTo(q, page + 1)}>Next</Link>}
            </nav>
          </>
        )}
      </main>
    </>
  )
}
