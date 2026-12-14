import Link from 'next/link'
import { redirect } from 'next/navigation'
import { TopBar } from '@/app/top-bar'
import { requireRole } from '@/lib/auth'
import { formatDate, formatIst, formatPaise, todayIst } from '@/lib/format'
import { DISPUTE_STATUS, PROMISE_STATE } from '@/lib/labels'
import { createClient } from '@/lib/supabase/server'
import type { PromiseRow } from './types'
import { MarkForm } from './mark-form'

export const metadata = { title: 'Promises to pay - Duezy' }

const PAGE_SIZE = 25
const LISTS = {
  today: { label: 'Due today', states: ['today'], empty: 'No promises are due today.' },
  upcoming: { label: 'Upcoming', states: ['upcoming'], empty: 'No upcoming promises.' },
  to_confirm: { label: 'To confirm', states: ['to_confirm'], empty: 'No past promises are waiting for you.' },
  broken: { label: 'Broken', states: ['broken'], empty: 'No broken promises.' },
  kept: { label: 'Kept', states: ['kept', 'partly_kept'], empty: 'No kept promises yet.' },
}
type List = keyof typeof LISTS

function linkTo(list: List, page = 1) {
  const params = new URLSearchParams({ show: list })
  if (page > 1) params.set('page', String(page))
  return `/lender/promises?${params}`
}

export default async function PromisesPage({ searchParams }: PageProps<'/lender/promises'>) {
  await requireRole('lender')
  const params = await searchParams
  const list: List = typeof params.show === 'string' && Object.hasOwn(LISTS, params.show) ? (params.show as List) : 'today'
  const page = typeof params.page === 'string' && /^[1-9]\d{0,4}$/.test(params.page) ? Number(params.page) : 1

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('lender_promises', {
    p_states: LISTS[list].states,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
  })
  if (error) throw new Error(`Could not load promises: ${error.message}`)
  const promises = data as PromiseRow[]

  // For example, the last page emptied after its promises were marked.
  if (!promises.length && page > 1) redirect(linkTo(list))

  const total = promises[0]?.total_count ?? 0
  const first = (page - 1) * PAGE_SIZE + 1
  const today = todayIst()

  return (
    <>
      <TopBar />
      <main className="page narrow">
        <p><Link href="/lender">Back to dashboard</Link></p>
        <h1>Promises to pay</h1>
        <p className="muted">Only you can confirm a payment. Marking a promise does not change the loan balance.</p>
        <nav className="tabs" aria-label="Promise lists">
          {(Object.keys(LISTS) as List[]).map((key) => (
            <Link key={key} href={linkTo(key)} aria-current={key === list ? 'page' : undefined}>{LISTS[key].label}</Link>
          ))}
        </nav>

        {promises.length === 0 ? (
          <p>{LISTS[list].empty}</p>
        ) : (
          <>
            <ul className="rows">
              {promises.map((promise) => (
                <li key={promise.id}>
                  <div className="loan">
                    <strong>{promise.borrower_name}</strong>
                    <strong className="num">{formatPaise(promise.amount_paise)}</strong>
                  </div>
                  <div className="loan">
                    <span>Loan {promise.loan_number}</span>
                    <span className="nowrap">By {formatDate(promise.promised_on)}</span>
                  </div>
                  <div className="muted">Recorded by {promise.agent_name}, {formatIst(promise.created_at)}</div>
                  {promise.marked_at && (
                    <div>
                      <strong>{PROMISE_STATE[promise.state]}</strong>
                      {promise.state === 'partly_kept' && `, ${formatPaise(promise.received_paise ?? 0)} received`}
                      , marked {formatIst(promise.marked_at)}
                    </div>
                  )}
                  {promise.dispute_status && (
                    <div>
                      <Link href={promise.dispute_status === 'resolved' ? '/lender/disputes?show=resolved' : '/lender/disputes'}>
                        Borrower disputed this promise
                      </Link>: {DISPUTE_STATUS[promise.dispute_status]}
                    </div>
                  )}
                  <div className="after-notice">
                    <MarkForm
                      key={`${promise.state} ${promise.marked_at}`} promiseId={promise.id}
                      passed={promise.promised_on < today} marked={promise.marked_at !== null}
                    />
                  </div>
                </li>
              ))}
            </ul>
            <nav className="pager" aria-label="Promise pages">
              <span>Showing {first} to {first + promises.length - 1} of {total}</span>
              {page > 1 && <Link href={linkTo(list, page - 1)}>Previous</Link>}
              {first + promises.length - 1 < total && <Link href={linkTo(list, page + 1)}>Next</Link>}
            </nav>
          </>
        )}
      </main>
    </>
  )
}
