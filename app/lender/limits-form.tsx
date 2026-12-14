'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { saveLimits } from './actions'

export function LimitsForm({ daily, weekly }: { daily: number; weekly: number }) {
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null)
  const [pending, startTransition] = useTransition()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setMessage(null)
    startTransition(async () => {
      try {
        const problem = await saveLimits(Number(fields.get('daily')), Number(fields.get('weekly')))
        setMessage(problem ? { text: problem, bad: true } : { text: 'Contact limits saved.' })
      } catch {
        setMessage({ text: 'We lost the connection. Refresh the page to see whether this was saved.', bad: true })
      }
    })
  }

  return (
    <>
      <form className="filters" onSubmit={submit}>
        <label>
          Contacts per day
          <input name="daily" type="number" min={1} max={10} defaultValue={daily} required />
        </label>
        <label>
          Contacts per week
          <input name="weekly" type="number" min={1} max={70} defaultValue={weekly} required />
        </label>
        <button disabled={pending}>{pending ? 'Saving…' : 'Save limits'}</button>
      </form>
      <div aria-live="polite">
        {message && <p className={`notice ${message.bad ? 'bad' : 'good'}`}>{message.text}</p>}
      </div>
    </>
  )
}
