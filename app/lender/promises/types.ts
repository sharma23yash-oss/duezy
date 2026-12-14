import type { DISPUTE_STATUS, PROMISE_STATE } from '@/lib/labels'

// One row of the lender_promises database function.
export type PromiseRow = {
  id: string
  state: keyof typeof PROMISE_STATE
  promised_on: string
  amount_paise: number
  received_paise: number | null
  marked_at: string | null
  created_at: string
  borrower_name: string
  loan_number: string
  agent_name: string
  dispute_status: keyof typeof DISPUTE_STATUS | null
  total_count: number
}
