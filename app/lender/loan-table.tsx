'use client'

import { useState, useTransition } from 'react'
import { formatDate, formatPaise } from '@/lib/format'
import { STATUS } from '@/lib/labels'
import { assignLoans, setPaused } from './actions'

export type Loan = {
  id: string
  loan_number: string
  borrower_name: string
  outstanding_paise: number
  overdue_paise: number
  next_due_date: string | null
  status: keyof typeof STATUS
  agent_name: string | null
  total_count: number
}
export type PauseReason = { loan_id: string; by_lender: boolean; by_dispute: boolean }
export type Agent = { id: string; full_name: string }

const NOBODY = 'nobody'
const countLoans = (count: number) => `${count} ${count === 1 ? 'loan' : 'loans'}`

export function LoanTable({ loans, agents, pauses }: { loans: Loan[]; agents: Agent[]; pauses: PauseReason[] }) {
  const [selected, setSelected] = useState<string[]>([])
  const [agent, setAgent] = useState('')
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null)
  const [pending, startTransition] = useTransition()

  const reasons = new Map(pauses.map((pause) => [pause.loan_id, pause]))
  const everyId = loans.map((loan) => loan.id)
  const allSelected = selected.length === loans.length

  function toggle(id: string) {
    setSelected(selected.includes(id) ? selected.filter((other) => other !== id) : [...selected, id])
  }

  function run<Result extends { count: number }>(
    work: () => Promise<Result | { problem: string }>, describe: (loans: string, result: Result) => string,
  ) {
    setMessage(null)
    startTransition(async () => {
      try {
        const result = await work()
        if ('problem' in result) return setMessage({ text: result.problem, bad: true })
        setMessage({ text: describe(countLoans(result.count), result) })
        setSelected([])
      } catch {
        setMessage({ text: 'We lost the connection. Check the list before trying again.', bad: true })
      }
    })
  }

  function assign() {
    const name = agents.find(({ id }) => id === agent)?.full_name
    run(
      () => assignLoans(selected, agent === NOBODY ? null : agent),
      (count) => (name ? `${count} assigned to ${name}.` : `${count} now without an agent.`),
    )
  }

  const idle = pending || selected.length === 0

  return (
    <>
      <div className="bulk" role="group" aria-label="Change selected loans">
        <span>{selected.length} selected</span>
        <select aria-label="Agent" value={agent} onChange={(event) => setAgent(event.target.value)}>
          <option value="">Choose an agent</option>
          {agents.map(({ id, full_name }) => <option key={id} value={id}>{full_name}</option>)}
          <option value={NOBODY}>No agent</option>
        </select>
        <button onClick={assign} disabled={idle || !agent}>Assign</button>
        <button
          className="quiet" disabled={idle}
          onClick={() => run(() => setPaused(selected, true), (count) => `${count} paused. Agents cannot start a contact.`)}
        >Pause</button>
        <button
          className="quiet" disabled={idle}
          onClick={() => run(() => setPaused(selected, false), (count, { held }) => (
            held ? `Your own pause is off. ${countLoans(held)} will stay paused until you reply to the dispute.` : `${count} active.`
          ))}
        >Resume</button>
      </div>
      <div aria-live="polite">
        {message && <p className={`notice ${message.bad ? 'bad' : 'good'}`}>{message.text}</p>}
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox" aria-label="Select all loans on this page"
                  checked={allSelected} onChange={() => setSelected(allSelected ? [] : everyId)}
                />
              </th>
              <th>Loan</th><th>Borrower</th><th className="num">Outstanding</th><th className="num">Overdue</th>
              <th>Next due</th><th>Agent</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {loans.map((loan) => (
              <tr key={loan.id}>
                <td>
                  <input
                    type="checkbox" aria-label={`Select ${loan.loan_number}`}
                    checked={selected.includes(loan.id)} onChange={() => toggle(loan.id)}
                  />
                </td>
                <td className="nowrap">{loan.loan_number}</td>
                <td>{loan.borrower_name}</td>
                <td className="num">{formatPaise(loan.outstanding_paise)}</td>
                <td className="num">{formatPaise(loan.overdue_paise)}</td>
                <td className="nowrap">{loan.next_due_date ? formatDate(loan.next_due_date) : 'Not given'}</td>
                <td>{loan.agent_name ?? <span className="muted">No agent</span>}</td>
                <td>
                  {STATUS[loan.status]}
                  {reasons.get(loan.id)?.by_lender && <div className="muted">By you</div>}
                  {reasons.get(loan.id)?.by_dispute && <div className="muted">Dispute needs a reply</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
