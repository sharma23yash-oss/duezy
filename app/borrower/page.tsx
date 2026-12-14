import { TopBar } from '@/app/top-bar'
import { requireRole } from '@/lib/auth'
import { formatDate, formatIst, formatPaise } from '@/lib/format'
import { CHANNEL, DISPUTE_REASON, DISPUTE_STATUS, OUTCOME, STATUS } from '@/lib/labels'
import { createClient } from '@/lib/supabase/server'
import { CallerCheck } from './caller-check'
import { DisputeForm } from './dispute-form'

export const metadata = { title: 'Your loans - Duezy' }

type Loan = {
  id: string
  org_id: string
  loan_number: string
  outstanding_paise: number
  overdue_paise: number
  next_due_date: string | null
  status: keyof typeof STATUS
}
type Contact = {
  attempt_id: string
  started_at: string
  channel: keyof typeof CHANNEL
  outcome: keyof typeof OUTCOME
  agent_name: string
  lender_name: string
  loan_number: string
  dispute_reason: keyof typeof DISPUTE_REASON | null
  dispute_details: string | null
  disputed_at: string | null
  dispute_status: keyof typeof DISPUTE_STATUS | null
  dispute_reply: string | null
  dispute_replied_at: string | null
  dispute_resolved_at: string | null
}

// The shared labels are written for lenders and agents.
const outcomeForBorrower = (outcome: Contact['outcome']) =>
  outcome === 'disputed' ? 'You said the loan is wrong' : OUTCOME[outcome]

export default async function BorrowerPage() {
  const profile = await requireRole('borrower')
  const supabase = await createClient()
  const [loans, lenders, contacts] = await Promise.all([
    supabase
      .from('loans')
      .select('id, org_id, loan_number, outstanding_paise, overdue_paise, next_due_date, status')
      .order('loan_number')
      .returns<Loan[]>(),
    supabase.from('organizations').select('id, name').returns<{ id: string; name: string }[]>(),
    supabase.rpc('my_contact_log'),
  ])
  if (loans.error || lenders.error || contacts.error) throw new Error('Could not load your page')

  const lenderNames = new Map(lenders.data.map(({ id, name }) => [id, name]))
  const log = contacts.data as Contact[]

  return (
    <>
      <TopBar />
      <main className="page narrow">
        <h1>Hello, {profile.full_name}</h1>

        <h2>Check a caller</h2>
        <CallerCheck />

        <h2>Your loans</h2>
        {loans.data.length === 0 ? (
          <p className="muted">No loans are linked to your account.</p>
        ) : (
          <ul className="rows">
            {loans.data.map((loan) => (
              <li className="loan" key={loan.id}>
                <div>
                  <strong>{lenderNames.get(loan.org_id)}</strong>
                  <div className="muted">
                    {loan.loan_number}
                    {loan.next_due_date && `, due ${formatDate(loan.next_due_date)}`}
                  </div>
                  {loan.status === 'closed' && <div>{STATUS.closed}</div>}
                </div>
                <div className="num">
                  <strong>{formatPaise(loan.overdue_paise)}</strong> overdue
                  <div className="muted">of {formatPaise(loan.outstanding_paise)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}

        <h2>Who contacted you</h2>
        <p className="muted">
          Every contact started through Duezy about your loans. Duezy allows contact only from 8 am to 7 pm IST.
        </p>
        {log.length === 0 ? (
          <p>No one has contacted you through Duezy yet.</p>
        ) : (
          <ul className="rows">
            {log.map((contact) => (
              <li key={contact.attempt_id}>
                <div><strong>{CHANNEL[contact.channel]}</strong>, {formatIst(contact.started_at)}</div>
                <div>{contact.agent_name} from {contact.lender_name}, about loan {contact.loan_number}</div>
                <div className="muted">Result: {outcomeForBorrower(contact.outcome)}</div>
                {contact.dispute_reason && contact.disputed_at ? (
                  <div className="notice disputed">
                    <strong>You disputed this: {DISPUTE_REASON[contact.dispute_reason]}</strong>
                    <div>{formatIst(contact.disputed_at)}</div>
                    {contact.dispute_details && <p className="notes">{contact.dispute_details}</p>}
                    {contact.dispute_reply && contact.dispute_replied_at && (
                      <div className="reply">
                        <strong>Reply from {contact.lender_name}</strong>
                        <div>{formatIst(contact.dispute_replied_at)}</div>
                        <p className="notes">{contact.dispute_reply}</p>
                      </div>
                    )}
                    {contact.dispute_status && (
                      <div className="reply">
                        Status: <strong>{DISPUTE_STATUS[contact.dispute_status]}</strong>
                        {contact.dispute_resolved_at && `, ${formatIst(contact.dispute_resolved_at)}`}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="dispute"><DisputeForm attemptId={contact.attempt_id} /></div>
                )}
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  )
}
