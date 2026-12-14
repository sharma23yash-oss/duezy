'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { DISPUTE_REASON, PROMISE_DISPUTE_REASON } from '@/lib/labels'
import { sendDispute } from './actions'

export function DisputeForm({ about, id }: { about: 'contact' | 'promise'; id: string }) {
  const [open, setOpen] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    startTransition(async () => {
      try {
        setProblem(await sendDispute(
          about, id, form.get('reason') as keyof typeof DISPUTE_REASON, String(form.get('details')),
        ))
      } catch {
        setProblem('We lost the connection. Refresh the page to see whether your dispute was sent.')
      }
    })
  }

  const reasons = about === 'promise' ? PROMISE_DISPUTE_REASON : DISPUTE_REASON
  if (!open) {
    return (
      <button className="quiet" onClick={() => setOpen(true)}>
        {about === 'promise' ? 'Dispute this promise' : 'Dispute'}
      </button>
    )
  }

  return (
    <form className="outcome" onSubmit={submit}>
      <label>
        What was wrong?
        <select name="reason" defaultValue="" required autoFocus>
          <option value="" disabled>Choose a reason</option>
          {Object.entries(reasons).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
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
