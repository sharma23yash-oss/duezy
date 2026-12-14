'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { markPromise, type Mark } from './actions'

// "passed" means the promised day is over, so partly kept and broken apply.
export function MarkForm({ promiseId, passed, marked }: { promiseId: string; passed: boolean; marked: boolean }) {
  const [open, setOpen] = useState(!marked)
  const [mark, setMark] = useState<Mark | ''>(passed || marked ? '' : 'kept')
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!mark) return
    const received = String(new FormData(event.currentTarget).get('received') ?? '')
    startTransition(async () => {
      try {
        setProblem(await markPromise(promiseId, mark, received))
      } catch {
        setProblem('We lost the connection. Refresh the page to see whether this was saved.')
      }
    })
  }

  if (!open) return <button className="quiet" onClick={() => setOpen(true)}>Change result</button>

  return (
    <form className="outcome" onSubmit={submit}>
      {(passed || marked) && (
        <label>
          What happened?
          <select value={mark} onChange={(event) => setMark(event.target.value as Mark)} required>
            <option value="" disabled>Choose a result</option>
            <option value="kept">Kept: paid in full</option>
            {passed && <option value="partly_kept">Partly kept: paid some</option>}
            {passed && <option value="broken">Broken: paid nothing</option>}
            {marked && <option value="clear">Not confirmed yet</option>}
          </select>
        </label>
      )}
      {mark === 'partly_kept' && (
        <label>
          Amount received (₹)
          <input name="received" inputMode="decimal" autoComplete="off" maxLength={20} required />
        </label>
      )}
      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="bulk">
        <button disabled={pending}>{pending ? 'Saving…' : passed || marked ? 'Save result' : 'Mark as kept'}</button>
        {marked && <button type="button" className="quiet" disabled={pending} onClick={() => setOpen(false)}>Cancel</button>}
      </div>
    </form>
  )
}
