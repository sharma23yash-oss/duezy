import { TopBar } from '@/app/top-bar'
import { requireRole } from '@/lib/auth'
import { formatDate, formatIst, formatPaise } from '@/lib/format'
import { CHANNEL, DISPUTE_REASON, DISPUTE_STATUS, OUTCOME, PROMISE_DISPUTE_REASON, PROMISE_STATE, STATUS } from '@/lib/labels'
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
type Dispute = {
  dispute_reason: keyof typeof DISPUTE_REASON | null
  dispute_details: string | null
  disputed_at: string | null
  dispute_status: keyof typeof DISPUTE_STATUS | null
  dispute_reply: string | null
  dispute_replied_at: string | null
  dispute_resolved_at: string | null
}
type Promised = Dispute & {
  promise_id: string
  promised_on: string
  amount_paise: number
  recorded_at: string
  result: 'kept' | 'partly_kept' | 'broken' | null
  received_paise: number | null
  agent_name: string
  lender_name: string
  loan_number: string
}
type Contact = Dispute & {
  attempt_id: string
  started_at: string
  channel: keyof typeof CHANNEL
  outcome: keyof typeof OUTCOME
  agent_name: string
  lender_name: string
  loan_number: string
}

// The shared labels are written for lenders and agents.
const outcomeForBorrower = (outcome: Contact['outcome']) =>
  outcome === 'disputed' ? 'You said the loan is wrong' : OUTCOME[outcome]

function DisputeNotice({ dispute, lender, reasons }: {
  dispute: Dispute; lender: string; reasons: Partial<typeof DISPUTE_REASON>
}) {
  return (
    <div className="notice disputed">
      <strong>You disputed this: {dispute.dispute_reason && reasons[dispute.dispute_reason]}</strong>
      <div>{dispute.disputed_at && formatIst(dispute.disputed_at)}</div>
      {dispute.dispute_details && <p className="notes">{dispute.dispute_details}</p>}
      {dispute.dispute_reply && dispute.dispute_replied_at && (
        <div className="reply">
          <strong>Reply from {lender}</strong>
          <div>{formatIst(dispute.dispute_replied_at)}</div>
          <p className="notes">{dispute.dispute_reply}</p>
        </div>
      )}
      {dispute.dispute_status && (
        <div className="reply">
          Status: <strong>{DISPUTE_STATUS[dispute.dispute_status]}</strong>
          {dispute.dispute_resolved_at && `, ${formatIst(dispute.dispute_resolved_at)}`}
          {dispute.dispute_status === 'open' && <div>Contact about this loan is paused until {lender} replies.</div>}
        </div>
      )}
    </div>
  )
}

export default async function BorrowerPage() {
  const profile = await requireRole('borrower')
  const supabase = await createClient()
  const [loans, lenders, contacts, promised] = await Promise.all([
    supabase
      .from('loans')
      .select('id, org_id, loan_number, outstanding_paise, overdue_paise, next_due_date, status')
      .order('loan_number')
      .returns<Loan[]>(),
    supabase.from('organizations').select('id, name').returns<{ id: string; name: string }[]>(),
    supabase.rpc('my_contact_log'),
    supabase.rpc('my_promises'),
  ])
  if (loans.error || lenders.error || contacts.error || promised.error) throw new Error('Could not load your page')

  const lenderNames = new Map(lenders.data.map(({ id, name }) => [id, name]))
  const log = contacts.data as Contact[]
  const promises = promised.data as Promised[]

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

        <h2>Your promises to pay</h2>
        {promises.length === 0 ? (
          <p className="muted">No promises are recorded for you.</p>
        ) : (
          <ul className="rows">
            {promises.map((promise) => (
              <li key={promise.promise_id}>
                <div><strong>{formatPaise(promise.amount_paise)}</strong> by <strong>{formatDate(promise.promised_on)}</strong></div>
                <div>{promise.lender_name}, loan {promise.loan_number}</div>
                <div className="muted">Recorded by {promise.agent_name}, {formatIst(promise.recorded_at)}</div>
                {promise.result && (
                  <div>
                    Your lender marked this: {PROMISE_STATE[promise.result]}
                    {promise.result === 'partly_kept' && `, ${formatPaise(promise.received_paise ?? 0)} received`}
                  </div>
                )}
                {promise.disputed_at
                  ? <DisputeNotice dispute={promise} lender={promise.lender_name} reasons={PROMISE_DISPUTE_REASON} />
                  : <div className="dispute"><DisputeForm about="promise" id={promise.promise_id} /></div>}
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
                {contact.disputed_at
                  ? <DisputeNotice dispute={contact} lender={contact.lender_name} reasons={DISPUTE_REASON} />
                  : <div className="dispute"><DisputeForm about="contact" id={contact.attempt_id} /></div>}
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  )
}
