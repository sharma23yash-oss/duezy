'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import type { CHANNEL, OUTCOME } from '@/lib/labels'
import { createClient } from '@/lib/supabase/server'

export type Contact = { attempt_id: string; phone: string; code: string; expires_at: string }
export type StartResult = { contact: Contact } | { refused: string }

const REFUSED: Record<string, string> = {
  outside_hours: 'Contact refused. Borrowers can be contacted only from 8 am to 7 pm IST. This attempt was logged.',
  loan_not_active: 'Contact refused. This loan is paused or closed.',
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

// Returns a message when something went wrong, or null when saved.
export async function saveOutcome(
  attemptId: string, outcome: keyof typeof OUTCOME, notes: string,
): Promise<string | null> {
  await requireRole('agent')
  if (outcome === 'pending') return 'Choose an outcome.'
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('contact_attempts')
    .update({ outcome, notes: String(notes).trim().slice(0, 1000) || null })
    .eq('id', attemptId)
    .eq('outcome', 'pending')
    .select('id')
  if (error) {
    console.error('Saving outcome failed:', error.message)
    return 'The outcome was not saved. Try again in a moment.'
  }
  revalidatePath('/agent', 'layout')
  return data.length ? null : 'This outcome was already recorded.'
}
