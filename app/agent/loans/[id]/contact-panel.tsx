'use client'

import { useEffect, useState, useTransition } from 'react'
import { formatIst } from '@/lib/format'
import { CHANNEL } from '@/lib/labels'
import { startContact, type Contact } from '../../actions'

type Channel = keyof typeof CHANNEL
const CODE_LIFETIME = 10 * 60 * 1000

export function ContactPanel({ loanId }: { loanId: string }) {
  const [channel, setChannel] = useState<Channel>('call')
  const [contact, setContact] = useState<(Contact & { channel: Channel }) | null>(null)
  const [message, setMessage] = useState('')
  const [pending, startTransition] = useTransition()

  // The number and code leave the screen when the code stops working.
  useEffect(() => {
    if (!contact) return
    const timer = setTimeout(() => {
      setContact(null)
      setMessage('The code has expired. A new contact counts towards the borrower’s daily and weekly limits.')
    }, CODE_LIFETIME)
    return () => clearTimeout(timer)
  }, [contact])

  function start() {
    setMessage('')
    setContact(null)
    startTransition(async () => {
      try {
        const result = await startContact(loanId, channel)
        if ('refused' in result) setMessage(result.refused)
        else setContact({ ...result.contact, channel })
      } catch {
        setMessage('We lost the connection. Refresh the page before trying again.')
      }
    })
  }

  const written = contact?.channel === 'sms' || contact?.channel === 'whatsapp'

  return (
    <section>
      <div className="start">
        <label>
          Contact by
          <select value={channel} onChange={(event) => setChannel(event.target.value as Channel)}>
            {Object.entries(CHANNEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button onClick={start} disabled={pending}>
          {pending ? 'Starting…' : contact ? 'Start another contact' : 'Start contact'}
        </button>
      </div>

      <div aria-live="polite">
        {message && <p className="notice bad">{message}</p>}
        {contact && (
          <div className="contact-card">
            <dl>
              <div>
                <dt>Phone number</dt>
                <dd>{contact.channel === 'call' ? <a href={`tel:${contact.phone}`}>{contact.phone}</a> : contact.phone}</dd>
              </div>
              <div>
                <dt>Caller code</dt>
                <dd className="code">{contact.code.slice(0, 3)} {contact.code.slice(3)}</dd>
              </div>
            </dl>
            <p>
              {written ? 'Include this code in your message.' : 'Read this code to the borrower.'}{' '}
              They can type it into their Duezy page to check that you are genuine. It works once, until{' '}
              {formatIst(contact.expires_at)}.
            </p>
            <p><strong>Never ask the borrower for a code, OTP or password.</strong></p>
          </div>
        )}
      </div>
    </section>
  )
}
