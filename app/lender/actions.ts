'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export type BulkResult = { count: number } | { problem: string }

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

export async function setPaused(loanIds: string[], paused: boolean): Promise<BulkResult> {
  await requireRole('lender')
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('loans')
    .update({ status: paused ? 'paused' : 'active' })
    .in('id', loanIds)
    .neq('status', 'closed')
    .select('id')
  if (error) {
    console.error('Changing loan status failed:', error.message)
    return FAILED
  }
  revalidatePath('/lender')
  return { count: data.length }
}
