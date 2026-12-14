import Link from 'next/link'
import { notFound } from 'next/navigation'
import { TopBar } from '@/app/top-bar'
import { requireRole } from '@/lib/auth'
import { formatDate, formatIst, formatPaise, todayIst } from '@/lib/format'
import { CHANNEL, OUTCOME, PROMISE_STATE, STATUS } from '@/lib/labels'
import { createClient } from '@/lib/supabase/server'
import { UUID } from '@/lib/uuid'
import { ContactPanel } from './contact-panel'
import { OutcomeForm } from './outcome-form'

export const metadata = { title: 'Loan - Duezy' }

type Loan = {
  id: string
  borrower_id: string
  loan_number: string
  principal_paise: number
  outstanding_paise: number
  overdue_paise: number
  next_due_date: string | null
  status: keyof typeof STATUS
}
type Attempt = {
  id: string
  started_at: string
  channel: keyof typeof CHANNEL
  outcome: keyof typeof OUTCOME
  notes: string | null
}

type Promised = {
  contact_attempt_id: string
  promised_on: string
  amount_paise: number
  result: 'kept' | 'partly_kept' | 'broken' | null
}

export default async function AgentLoanPage({ params }: PageProps<'/agent/loans/[id]'>) {
  await requireRole('agent')
  const { id } = await params
  if (!UUID.test(id)) notFound()

  // Row-level security returns nothing for a loan assigned to someone else.
  const supabase = await createClient()
  const { data: loan, error } = await supabase
    .from('loans')
    .select('id, borrower_id, loan_number, principal_paise, outstanding_paise, overdue_paise, next_due_date, status')
    .eq('id', id)
    .maybeSingle<Loan>()
  if (error) throw new Error(`Could not load the loan: ${error.message}`)
  if (!loan) notFound()

  const [borrower, attempts, hours, promised] = await Promise.all([
    supabase.from('borrowers').select('full_name').eq('id', loan.borrower_id).maybeSingle<{ full_name: string }>(),
    supabase
      .from('contact_attempts')
      .select('id, started_at, channel, outcome, notes')
      .eq('loan_id', id)
      .order('started_at', { ascending: false })
      .limit(20)
      .returns<Attempt[]>(),
    supabase.rpc('is_contact_allowed', { p_at: new Date().toISOString() }),
    supabase
      .from('promises')
      .select('contact_attempt_id, promised_on, amount_paise, result')
      .eq('loan_id', id)
      .returns<Promised[]>(),
  ])
  if (borrower.error || attempts.error || hours.error || promised.error) {
    throw new Error('Could not load the loan details')
  }
  const promises = new Map(promised.data.map((promise) => [promise.contact_attempt_id, promise]))
  const today = todayIst()

  return (
    <>
      <TopBar />
      <main className="page narrow">
        <p><Link href="/agent">Back to assigned loans</Link></p>
        <h1>{borrower.data?.full_name}</h1>
        <p className="muted">Loan {loan.loan_number}</p>
        <dl className="facts">
          <div><dt>Overdue</dt><dd>{formatPaise(loan.overdue_paise)}</dd></div>
          <div><dt>Outstanding</dt><dd>{formatPaise(loan.outstanding_paise)}</dd></div>
          <div><dt>Principal</dt><dd>{formatPaise(loan.principal_paise)}</dd></div>
          <div><dt>Next due</dt><dd>{loan.next_due_date ? formatDate(loan.next_due_date) : 'Not given'}</dd></div>
        </dl>

        <h2>Contact the borrower</h2>
        {loan.status !== 'active' ? (
          <p className="notice">This loan is {STATUS[loan.status].toLowerCase()}, so you cannot contact the borrower.</p>
        ) : (
          <>
            {!hours.data && (
              <p className="notice bad">
                Contact is closed now. Borrowers can be contacted only from 8 am to 7 pm IST. Any attempt is refused and logged.
              </p>
            )}
            <ContactPanel loanId={loan.id} />
          </>
        )}

        <h2>Your contacts on this loan</h2>
        {attempts.data.length === 0 ? (
          <p className="muted">You have not contacted this borrower yet.</p>
        ) : (
          <ul className="rows">
            {attempts.data.map((attempt) => {
              const promise = promises.get(attempt.id)
              return (
              <li key={attempt.id}>
                <strong>{CHANNEL[attempt.channel]}</strong>, {formatIst(attempt.started_at)}
                {attempt.outcome === 'pending' ? (
                  <OutcomeForm attemptId={attempt.id} today={today} outstandingPaise={loan.outstanding_paise} />
                ) : (
                  <>
                    <div>
                      {OUTCOME[attempt.outcome]}
                      {promise && ` ${formatPaise(promise.amount_paise)} by ${formatDate(promise.promised_on)}`}
                    </div>
                    {promise?.result && <div className="muted">Lender marked this: {PROMISE_STATE[promise.result]}</div>}
                    {attempt.notes && <p className="notes">{attempt.notes}</p>}
                  </>
                )}
              </li>
              )
            })}
          </ul>
        )}
      </main>
    </>
  )
}
