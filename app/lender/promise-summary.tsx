import Link from 'next/link'
import { formatDate, formatPaise } from '@/lib/format'
import { PROMISE_STATE } from '@/lib/labels'
import type { PromiseRow } from './promises/types'

export type PromiseTotal = {
  state: keyof typeof PROMISE_STATE
  promise_count: number
  amount_paise: number
}
// The order shown on the dashboard. Kept promises are on the full page.
export const SHOWN = ['today', 'upcoming', 'to_confirm', 'broken'] as const

export function PromiseSummary({ totals, promises }: { totals: PromiseTotal[]; promises: PromiseRow[] }) {
  const byState = new Map(totals.map((total) => [total.state, total]))

  return (
    <>
      <h2>Promises to pay</h2>
      <dl className="totals">
        {SHOWN.map((state) => {
          const count = byState.get(state)?.promise_count ?? 0
          return (
          <div key={state}>
            <dt><Link href={`/lender/promises?show=${state}`}>{PROMISE_STATE[state]}</Link></dt>
            <dd>{formatPaise(byState.get(state)?.amount_paise ?? 0)}</dd>
            <dd className="count">{count} {count === 1 ? 'promise' : 'promises'}</dd>
          </div>
          )
        })}
      </dl>
      {promises.length === 0 ? (
        <p className="muted after-notice">No open or broken promises. Agents record them after speaking to a borrower.</p>
      ) : (
        <>
          <div className="table-wrap after-notice">
            <table>
              <thead>
                <tr><th>Status</th><th>Pay by</th><th>Borrower</th><th>Loan</th><th className="num">Amount</th><th>Agent</th></tr>
              </thead>
              <tbody>
                {promises.map((promise) => (
                  <tr key={promise.id}>
                    <td className={promise.state === 'broken' ? 'nowrap error' : 'nowrap'}>{PROMISE_STATE[promise.state]}</td>
                    <td className="nowrap">{formatDate(promise.promised_on)}</td>
                    <td>
                      {promise.borrower_name}
                      {promise.dispute_status && <div className="muted">Disputed</div>}
                    </td>
                    <td className="nowrap">{promise.loan_number}</td>
                    <td className="num">{formatPaise(promise.amount_paise)}</td>
                    <td>{promise.agent_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p><Link href="/lender/promises">See all promises and confirm payments</Link>. This table shows up to 5 of each.</p>
        </>
      )}
    </>
  )
}
