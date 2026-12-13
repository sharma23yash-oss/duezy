'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { OUTCOME } from '@/lib/labels'
import { saveOutcome } from '../../actions'

export function OutcomeForm({ attemptId }: { attemptId: string }) {
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  // onSubmit rather than action, so typed notes survive a failed save.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    startTransition(async () => {
      try {
        setProblem(await saveOutcome(
          attemptId, form.get('outcome') as keyof typeof OUTCOME, String(form.get('notes')),
        ))
      } catch {
        setProblem('We lost the connection. Your outcome may not be saved. Try again.')
      }
    })
  }

  return (
    <form className="outcome" onSubmit={submit}>
      <label>
        Outcome
        <select name="outcome" defaultValue="" required>
          <option value="" disabled>Choose an outcome</option>
          {Object.entries(OUTCOME).filter(([value]) => value !== 'pending').map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </label>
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
