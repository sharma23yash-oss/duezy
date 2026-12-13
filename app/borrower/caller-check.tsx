'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { checkCaller, type CallerResult } from './actions'

const PROBLEM = {
  unknown:
    'We could not confirm this caller. Hang up and call your lender, using the number on your loan papers and not one the caller gives you.',
  locked:
    'Too many wrong codes. Hang up and call your lender, using the number on your loan papers. You can check another code in 15 minutes.',
  format: 'The code has 6 digits. Ask the caller to read it again.',
  error: 'We could not check the code. Until you can check it, do not share any details or pay.',
}

export function CallerCheck() {
  const [code, setCode] = useState('')
  const [result, setResult] = useState<CallerResult | null>(null)
  const [pending, startTransition] = useTransition()

  function submit(event: FormEvent) {
    event.preventDefault()
    setResult(null)
    startTransition(async () => {
      try {
        setResult(await checkCaller(code))
      } catch {
        setResult({ kind: 'error' })
      }
    })
  }

  return (
    <section>
      <p>Is someone contacting you about your loan? Ask them for their Duezy code and type it here.</p>
      <form className="start" onSubmit={submit}>
        <label>
          Caller&apos;s code
          <input
            className="code" inputMode="numeric" autoComplete="off" maxLength={12} required
            readOnly={pending} value={code}
            // An old answer must never sit next to a new code.
            onChange={(event) => { setCode(event.target.value); setResult(null) }}
          />
        </label>
        <button disabled={pending}>{pending ? 'Checking…' : 'Check caller'}</button>
      </form>
      <div aria-live="assertive">
        {result?.kind === 'genuine' && (
          <p className="notice good">
            This caller is genuine: {result.agent} from {result.lender}, about loan {result.loan}.
          </p>
        )}
        {result && result.kind !== 'genuine' && <p className="notice bad">{PROBLEM[result.kind]}</p>}
      </div>
      <p className="hint">Never tell a caller an OTP, PIN or password, even if their code is genuine.</p>
    </section>
  )
}
