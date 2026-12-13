'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { parseLoanCsv, type LoanRow, type RowError } from '@/lib/loan-csv'
import { createClient } from '@/lib/supabase/server'

const PREVIEW_ROWS = 10

export type PreviewRow = Omit<LoanRow, 'phone' | 'borrower_ref'>
export type CheckResult =
  | { problem: string }
  | { newCount: number; updateCount: number; preview: PreviewRow[]; errors: RowError[] }
export type ImportResult = { problem: string } | { created: number; updated: number; skipped: number }

// Validates the file, then compares it with the loans already saved.
async function examine(text: string) {
  const parsed = parseLoanCsv(text)
  if ('problem' in parsed) return parsed

  const supabase = await createClient()
  const { data, error } = await supabase.rpc('existing_loans', {
    p_loan_numbers: parsed.rows.map((row) => row.loan_number),
  })
  if (error) {
    console.error('existing_loans failed:', error.message)
    return { problem: 'We could not check this file. Try again in a moment.' }
  }

  const owners = new Map(
    (data as { loan_number: string; borrower_ref: string }[]).map((loan) => [loan.loan_number, loan.borrower_ref]),
  )
  const rows: LoanRow[] = []
  const errors = [...parsed.errors]
  for (const row of parsed.rows) {
    const owner = owners.get(row.loan_number)
    if (owner !== undefined && owner !== row.borrower_ref) {
      errors.push({ row: row.row, problems: ['loan_number already belongs to a different borrower_ref in Duezy.'] })
    } else {
      rows.push(row)
    }
  }
  errors.sort((a, b) => a.row - b.row)
  const updateCount = rows.filter((row) => owners.has(row.loan_number)).length
  return { supabase, rows, errors, updateCount }
}

export async function checkCsv(text: string): Promise<CheckResult> {
  await requireRole('lender')
  const result = await examine(String(text))
  if ('problem' in result) return result
  return {
    newCount: result.rows.length - result.updateCount,
    updateCount: result.updateCount,
    preview: result.rows.slice(0, PREVIEW_ROWS).map(({ phone: _, borrower_ref: __, ...row }) => row),
    errors: result.errors,
  }
}

// Checks everything again: what the browser sends is never trusted.
export async function importCsv(filename: string, text: string): Promise<ImportResult> {
  await requireRole('lender')
  const result = await examine(String(text))
  if ('problem' in result) return result
  if (!result.rows.length) return { problem: 'There are no valid loans to import.' }

  const { data, error } = await result.supabase.rpc('import_loans', {
    p_filename: String(filename),
    p_rows: result.rows,
    p_errors: result.errors,
  })
  if (error) {
    console.error('import_loans failed:', error.message)
    return { problem: 'The import failed and nothing was saved. Try again in a moment.' }
  }
  revalidatePath('/lender', 'layout')
  return data as { created: number; updated: number; skipped: number }
}
