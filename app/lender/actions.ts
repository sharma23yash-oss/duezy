'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export type BulkResult = { count: number } | { problem: string }
export type PauseResult = { count: number; held: number } | { problem: string }

const FAILED = { problem: 'Nothing was changed. Try again in a moment.' }

// A null agent removes the current agent from the loans.
export async function assignLoans(loanIds: string[], agentId: string | null): Promise<BulkResult> {
  await requireRole('lender')
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('assign_loans', { p_loan_ids: loanIds, p_agent_id: agentId })
  if (error) {
    console.error('assign_loans failed:', error.message)
    return FAILED
  }
  revalidatePath('/lender')
  return { count: data as number }
}

// Adds or removes the lender's own pause. "held" counts the loans that stay
// paused after a resume because a dispute is waiting for a reply.
export async function setPaused(loanIds: string[], paused: boolean): Promise<PauseResult> {
  await requireRole('lender')
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('set_loans_paused', { p_loan_ids: loanIds, p_paused: paused })
  if (error) {
    console.error('set_loans_paused failed:', error.message)
    return FAILED
  }
  revalidatePath('/lender')
  return { count: data.count, held: data.held }
}

// Returns a message when something went wrong, or null when saved.
export async function saveLimits(daily: number, weekly: number): Promise<string | null> {
  await requireRole('lender')
  const invalid = 'Enter 1 to 10 contacts a day, and a weekly limit from the daily limit up to 70.'
  if (!Number.isInteger(daily) || !Number.isInteger(weekly)) return invalid
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('set_contact_limits', { p_daily: daily, p_weekly: weekly })
  if (error) {
    console.error('set_contact_limits failed:', error.message)
    return 'The limits were not saved. Try again in a moment.'
  }
  if (!data.saved) return invalid
  revalidatePath('/lender')
  return null
}
