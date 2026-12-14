'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import type { DISPUTE_REASON } from '@/lib/labels'
import { createClient } from '@/lib/supabase/server'

export type CallerResult =
  | { kind: 'genuine'; agent: string; lender: string; loan: string }
  | { kind: 'unknown' | 'locked' | 'format' | 'error' }

export async function checkCaller(typed: string): Promise<CallerResult> {
  await requireRole('borrower')
  // A typing slip should not use up one of the five tries.
  const code = String(typed).replace(/[\s-]/g, '')
  if (!/^\d{6}$/.test(code)) return { kind: 'format' }

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('verify_caller', { p_code: code })
  if (error) {
    console.error('verify_caller failed:', error.message)
    return { kind: 'error' }
  }
  if (data.verified) {
    return { kind: 'genuine', agent: data.agent_name, lender: data.lender_name, loan: data.loan_number }
  }
  return { kind: data.reason === 'too_many_attempts' ? 'locked' : 'unknown' }
}

// Returns a message when something went wrong, or null when sent.
export async function sendDispute(
  about: 'contact' | 'promise', id: string, reason: keyof typeof DISPUTE_REASON, details: string,
): Promise<string | null> {
  await requireRole('borrower')
  const supabase = await createClient()
  const fields = { p_reason: reason, p_details: String(details).trim().slice(0, 1000) }
  const { data, error } = about === 'promise'
    ? await supabase.rpc('dispute_promise', { p_promise_id: id, ...fields })
    : await supabase.rpc('dispute_contact', { p_attempt_id: id, ...fields })
  if (error) {
    console.error('Sending a dispute failed:', error.message)
    return 'Your dispute was not sent. Try again in a moment.'
  }
  revalidatePath('/borrower')
  return data.disputed ? null : 'You have already disputed this.'
}
