'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

const REFUSED: Record<string, string> = {
  already_resolved: 'This dispute was already resolved. Refresh the page to see it.',
  already_replied: 'A reply was already sent. Refresh the page to see it.',
  reply_needed: 'Write a reply first.',
}

// Returns a message when something went wrong, or null when saved.
export async function answerDispute(
  disputeId: string, reply: string | null, resolve: boolean,
): Promise<string | null> {
  await requireRole('lender')
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('answer_dispute', {
    p_dispute_id: disputeId,
    p_reply: reply === null ? null : String(reply).trim().slice(0, 1000),
    p_resolve: resolve === true,
  })
  if (error) {
    console.error('answer_dispute failed:', error.message)
    return 'Nothing was saved. Try again in a moment.'
  }
  if (!data.saved) return REFUSED[data.reason] ?? 'Nothing was saved.'
  revalidatePath('/lender', 'layout')
  return null
}
