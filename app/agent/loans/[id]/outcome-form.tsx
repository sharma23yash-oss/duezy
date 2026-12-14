'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { formatPaise } from '@/lib/format'
import { OUTCOME } from '@/lib/labels'
import { saveOutcome } from '../../actions'

type Props = { attemptId: string; today: string; outstandingPaise: number }

export function OutcomeForm({ attemptId, today, outstandingPaise }: Props) {
  const [outcome, setOutcome] = useState<keyof typeof OUTCOME | ''>('')
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  // onSubmit rather than action, so typed notes survive a failed save.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!outcome) return
    const form = new FormData(event.currentTarget)
    const promise = outcome === 'promised_to_pay'
      ? { date: String(form.get('date')), amount: String(form.get('amount')) }
      : null
    startTransition(async () => {
      try {
        setProblem(await saveOutcome(attemptId, outcome, String(form.get('notes')), promise))
      } catch {
        setProblem('We lost the connection. Your outcome may not be saved. Try again.')
      }
    })
  }

  return (
    <form className="outcome" onSubmit={submit}>
      <label>
        Outcome
        <select value={outcome} onChange={(event) => setOutcome(event.target.value as keyof typeof OUTCOME)} required>
          <option value="" disabled>Choose an outcome</option>
          {Object.entries(OUTCOME).filter(([value]) => value !== 'pending').map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
      {outcome === 'promised_to_pay' && (
        <>
          <label>
            Promised date
            <input name="date" type="date" min={today} required />
          </label>
          <label>
            Promised amount (₹)
            <input name="amount" inputMode="decimal" autoComplete="off" maxLength={20} required />
            <small>
              Up to {formatPaise(outstandingPaise)}. The borrower and lender can see the date and amount.
              You cannot change them after saving.
            </small>
          </label>
        </>
      )}
      <label>
        Notes (optional)
        <textarea name="notes" rows={3} maxLength={1000} />
        <small>Your lender can see these. They are not shown on the borrower&apos;s page.</small>
      </label>
      {problem && <p className="error" role="alert">{problem}</p>}
      <button disabled={pending}>{pending ? 'Saving…' : 'Save outcome'}</button>
    </form>
  )
}
