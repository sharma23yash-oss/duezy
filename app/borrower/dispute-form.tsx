'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { DISPUTE_REASON } from '@/lib/labels'
import { disputeContact } from './actions'

export function DisputeForm({ attemptId }: { attemptId: string }) {
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    startTransition(async () => {
      try {
        setProblem(await disputeContact(
          attemptId, form.get('reason') as keyof typeof DISPUTE_REASON, String(form.get('details')),
        ))
      } catch {
        setProblem('We lost the connection. Refresh the page to see whether your dispute was sent.')
      }
    })
  }

  if (!open) return <button className="quiet" onClick={() => setOpen(true)}>Dispute</button>

  return (
    <form className="outcome" onSubmit={submit}>
      <label>
        What was wrong?
        <select name="reason" defaultValue="" required autoFocus>
          <option value="" disabled>Choose a reason</option>
          {Object.entries(DISPUTE_REASON).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label>
        Details (optional)
        <textarea name="details" rows={3} maxLength={1000} />
        <small>Your lender and Duezy can see this. The agent cannot. You cannot change it after sending.</small>
      </label>
      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="bulk">
        <button disabled={pending}>{pending ? 'Sending…' : 'Send dispute'}</button>
        <button type="button" className="quiet" disabled={pending} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  )
}
