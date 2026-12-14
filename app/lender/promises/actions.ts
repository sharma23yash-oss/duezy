'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { toPaise } from '@/lib/loan-csv'
import { createClient } from '@/lib/supabase/server'

export type Mark = 'kept' | 'partly_kept' | 'broken' | 'clear'

const REFUSED: Record<string, string> = {
  too_early: 'The borrower has until the end of the promised day. Mark this tomorrow or later.',
  received_invalid: 'Enter an amount above zero and below the promised amount.',
}

// Returns a message when something went wrong, or null when saved.
export async function markPromise(promiseId: string, mark: Mark, received: string): Promise<string | null> {
  await requireRole('lender')
  const paise = mark === 'partly_kept' ? toPaise(String(received).trim()) : null
  if (mark === 'partly_kept' && paise === null) return 'Enter the amount in rupees, such as 5000 or 5000.50.'

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('mark_promise', {
    p_promise_id: promiseId,
    p_result: mark === 'clear' ? null : mark,
    p_received_paise: paise,
  })
  if (error) {
    console.error('mark_promise failed:', error.message)
    return 'Nothing was saved. Try again in a moment.'
  }
  if (!data.saved) return REFUSED[data.reason] ?? 'Nothing was saved.'
  revalidatePath('/lender', 'layout')
  return null
}
