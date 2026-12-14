'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { answerDispute } from './actions'

export function AnswerForm({ disputeId, replied }: { disputeId: string; replied: boolean }) {
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  // onSubmit rather than action, so a typed reply survives a failed save.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const reply = replied ? null : String(new FormData(event.currentTarget).get('reply'))
    const button = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null
    const resolve = button?.value === 'resolve'
    startTransition(async () => {
      try {
        setProblem(await answerDispute(disputeId, reply, resolve))
      } catch {
        setProblem('We lost the connection. Refresh the page to see whether this was saved.')
      }
    })
  }

  return (
    <form className="outcome" onSubmit={submit}>
      {!replied && (
        <label>
          Reply to the borrower
          <textarea name="reply" rows={3} maxLength={1000} required />
          <small>The borrower can see this. The agent cannot. You cannot change it after sending.</small>
        </label>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="bulk">
        {!replied && <button value="reply" disabled={pending}>Send reply</button>}
        <button className={replied ? undefined : 'quiet'} value="resolve" disabled={pending}>
          {replied ? 'Mark as resolved' : 'Send reply and resolve'}
        </button>
        {pending && <span role="status">Saving…</span>}
      </div>
    </form>
  )
}
