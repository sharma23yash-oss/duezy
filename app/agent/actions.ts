'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import type { CHANNEL, OUTCOME } from '@/lib/labels'
import { toPaise } from '@/lib/loan-csv'
import { createClient } from '@/lib/supabase/server'

export type Contact = { attempt_id: string; phone: string; code: string; expires_at: string }
export type StartResult = { contact: Contact } | { refused: string }

const REFUSED: Record<string, string> = {
  outside_hours: 'Contact refused. Borrowers can be contacted only from 8 am to 7 pm IST. This attempt was logged.',
  loan_not_active: 'Contact refused. This loan is paused or closed.',
  daily_limit: 'Contact refused. This borrower has reached the daily contact limit, counting all their loans with your lender. Try again tomorrow. This attempt was logged.',
  weekly_limit: 'Contact refused. This borrower has reached the weekly contact limit, counting all their loans with your lender. Try again from Monday. This attempt was logged.',
  no_phone: 'Contact refused. This borrower has no phone number. Ask your lender to add one.',
}

// The database decides whether contact is allowed, using its own clock.
export async function startContact(loanId: string, channel: keyof typeof CHANNEL): Promise<StartResult> {
  await requireRole('agent')
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('start_contact', { p_loan_id: loanId, p_channel: channel })
  if (error) {
    console.error('start_contact failed:', error.message)
    return {
      refused: error.code === '42501'
        ? 'This loan is no longer assigned to you.'
        : 'We could not start the contact. Try again in a moment.',
    }
  }
  if (!data.allowed) return { refused: REFUSED[data.reason] ?? 'Contact refused.' }

  revalidatePath('/agent', 'layout')
  const { attempt_id, phone, code, expires_at } = data
  return { contact: { attempt_id, phone, code, expires_at } }
}

const NOT_SAVED: Record<string, string> = {
  already_recorded: 'This outcome was already recorded.',
  promise_needed: 'Enter the date and amount the borrower promised.',
  date_past: 'The promised date cannot be in the past.',
  amount_invalid: 'The promised amount must be more than zero.',
  amount_too_high: 'The promised amount is more than the outstanding balance.',
}

// Returns a message when something went wrong, or null when saved.
export async function saveOutcome(
  attemptId: string, outcome: keyof typeof OUTCOME, notes: string,
  promise: { date: string; amount: string } | null,
): Promise<string | null> {
  await requireRole('agent')
  if (outcome === 'pending') return 'Choose an outcome.'
  const amount = promise ? toPaise(String(promise.amount).trim()) : null
  if (promise && !/^\d{4}-\d{2}-\d{2}$/.test(String(promise.date))) return NOT_SAVED.promise_needed
  if (promise && amount === null) return 'Enter the amount in rupees, such as 5000 or 5000.50.'

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('record_outcome', {
    p_attempt_id: attemptId,
    p_outcome: outcome,
    p_notes: String(notes).trim().slice(0, 1000),
    p_promised_on: promise?.date ?? null,
    p_amount_paise: amount,
  })
  if (error) {
    console.error('Saving outcome failed:', error.message)
    return 'The outcome was not saved. Try again in a moment.'
  }
  if (!data.saved) return NOT_SAVED[data.reason] ?? 'The outcome was not saved.'
  revalidatePath('/agent', 'layout')
  return null
}
