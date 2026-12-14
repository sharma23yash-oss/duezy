import Link from 'next/link'
import { redirect } from 'next/navigation'
import { TopBar } from '@/app/top-bar'
import { requireRole } from '@/lib/auth'
import { formatDate, formatIst, formatPaise } from '@/lib/format'
import { CHANNEL, DISPUTE_REASON, DISPUTE_STATUS, OUTCOME, PROMISE_DISPUTE_REASON } from '@/lib/labels'
import { createClient } from '@/lib/supabase/server'
import { AnswerForm } from './answer-form'

export const metadata = { title: 'Disputes - Duezy' }

const PAGE_SIZE = 25

type Dispute = {
  id: string
  created_at: string
  reason: keyof typeof DISPUTE_REASON
  details: string | null
  status: keyof typeof DISPUTE_STATUS
  reply: string | null
  replied_at: string | null
  resolved_at: string | null
  started_at: string
  channel: keyof typeof CHANNEL
  outcome: keyof typeof OUTCOME
  borrower_name: string
  loan_number: string
  agent_name: string
  promised_on: string | null
  promise_amount_paise: number | null
  total_count: number
}

// Promise disputes use fewer reasons, worded from the borrower's side.
const reasonFor = ({ reason, promised_on }: Dispute) =>
  promised_on ? { ...DISPUTE_REASON, ...PROMISE_DISPUTE_REASON }[reason] : DISPUTE_REASON[reason]

function linkTo(resolved: boolean, page = 1) {
  const params = new URLSearchParams()
  if (resolved) params.set('show', 'resolved')
  if (page > 1) params.set('page', String(page))
  const query = params.toString()
  return query ? `/lender/disputes?${query}` : '/lender/disputes'
}

export default async function DisputesPage({ searchParams }: PageProps<'/lender/disputes'>) {
  await requireRole('lender')
  const params = await searchParams
  const resolved = params.show === 'resolved'
  const page = typeof params.page === 'string' && /^[1-9]\d{0,4}$/.test(params.page) ? Number(params.page) : 1

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('lender_disputes', {
    p_resolved: resolved,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  })
  if (error) throw new Error(`Could not load disputes: ${error.message}`)
  const disputes = data as Dispute[]

  // For example, the last page emptied after its disputes were resolved.
  if (!disputes.length && page > 1) redirect(linkTo(resolved))

  const total = disputes[0]?.total_count ?? 0
  const first = (page - 1) * PAGE_SIZE + 1

  return (
    <>
      <TopBar />
      <main className="page narrow">
        <p><Link href="/lender">Back to dashboard</Link></p>
        <h1>Disputes</h1>
        <p className="muted">Contacts and promises that borrowers told you were wrong. Agents cannot see this page.
          Contact on a loan is paused until you reply to its disputes.</p>
        <nav className="tabs" aria-label="Dispute lists">
          <Link href={linkTo(false)} aria-current={resolved ? undefined : 'page'}>To resolve</Link>
          <Link href={linkTo(true)} aria-current={resolved ? 'page' : undefined}>Resolved</Link>
        </nav>

        {disputes.length === 0 ? (
          <p>{resolved ? 'No resolved disputes yet.' : 'No disputes to resolve.'}</p>
        ) : (
          <>
            <ul className="rows">
              {disputes.map((dispute) => (
                <li key={dispute.id}>
                  <div className="loan">
                    <strong>{reasonFor(dispute)}</strong>
                    <span className="nowrap">{DISPUTE_STATUS[dispute.status]}</span>
                  </div>
                  <div>{dispute.borrower_name}, loan {dispute.loan_number}</div>
                  {dispute.promised_on && dispute.promise_amount_paise !== null && (
                    <div>
                      About the promise to pay {formatPaise(dispute.promise_amount_paise)} by {formatDate(dispute.promised_on)}
                    </div>
                  )}
                  <div className="muted">
                    {CHANNEL[dispute.channel]} by {dispute.agent_name}, {formatIst(dispute.started_at)}.
                    {' '}Outcome: {OUTCOME[dispute.outcome]}
                  </div>
                  <div className="notice">
                    <strong>Borrower, {formatIst(dispute.created_at)}</strong>
                    <p className="notes">{dispute.details ?? 'No details given.'}</p>
                  </div>
                  {dispute.reply && dispute.replied_at && (
                    <div className="notice">
                      <strong>Your reply, {formatIst(dispute.replied_at)}</strong>
                      <p className="notes">{dispute.reply}</p>
                    </div>
                  )}
                  {dispute.resolved_at
                    ? <div className="after-notice">Resolved {formatIst(dispute.resolved_at)}</div>
                    : <div className="after-notice"><AnswerForm disputeId={dispute.id} replied={dispute.status === 'replied'} /></div>}
                </li>
              ))}
            </ul>
            <nav className="pager" aria-label="Dispute pages">
              <span>Showing {first} to {first + disputes.length - 1} of {total}</span>
              {page > 1 && <Link href={linkTo(resolved, page - 1)}>Previous</Link>}
              {first + disputes.length - 1 < total && <Link href={linkTo(resolved, page + 1)}>Next</Link>}
            </nav>
          </>
        )}
      </main>
    </>
  )
}
