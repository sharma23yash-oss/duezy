import Papa from 'papaparse'

export const COLUMNS = [
  'borrower_ref', 'borrower_name', 'phone', 'loan_number',
  'principal', 'outstanding', 'overdue', 'next_due_date',
] as const
type Column = (typeof COLUMNS)[number]

export const MAX_ROWS = 1000
export const MAX_CHARACTERS = 500_000

export type LoanRow = {
  row: number
  borrower_ref: string
  borrower_name: string
  phone: string
  loan_number: string
  principal_paise: number
  outstanding_paise: number
  overdue_paise: number
  next_due_date: string | null
}
export type RowError = { row: number; problems: string[] }
export type ParsedCsv = { problem: string } | { rows: LoanRow[]; errors: RowError[] }

// Accepts 50000, 50000.50, 50,000 and 1,25,000, with or without a rupee sign.
// Works on text, not decimals, so no paise are lost to rounding.
export function toPaise(text: string): number | null {
  const value = text.replace(/^₹\s*/, '')
  if (!/^(\d+|\d{1,3}(,\d{2})*,\d{3}|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(value)) return null
  const [whole, fraction = ''] = value.replaceAll(',', '').split('.')
  if (whole.length > 11) return null
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
}

function toPhone(text: string): string | null {
  const match = text.replace(/[\s-]/g, '').match(/^(?:\+?91)?(\d{10})$/)
  return match ? `+91${match[1]}` : null
}

// YYYY-MM-DD, or DD-MM-YYYY / DD/MM/YYYY with two-digit day and month.
function toIsoDate(text: string): string | null {
  const dayFirst = text.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/)
  const iso = dayFirst ? `${dayFirst[3]}-${dayFirst[2]}-${dayFirst[1]}` : text
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(iso)) return null
  const date = new Date(`${iso}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null
}

export function parseLoanCsv(text: string): ParsedCsv {
  if (text.length > MAX_CHARACTERS) return { problem: 'This file is too large. Split it into smaller files.' }
  if (text.includes('�')) {
    return { problem: 'Some characters could not be read. Save the file as "CSV UTF-8" and try again.' }
  }

  const parsed = Papa.parse<string[]>(text, { delimiter: ',' })
  const broken = parsed.errors.find((error) => error.type === 'Quotes')
  if (broken) {
    return { problem: `A quotation mark near row ${(broken.row ?? 0) + 1} is not closed properly. Fix it and try again.` }
  }

  const [header = [], ...lines] = parsed.data
  const names = header.map((name) => name.trim().toLowerCase())
  const missing = COLUMNS.filter((column) => !names.includes(column))
  if (missing.length) return { problem: `The first row must have column names. Missing: ${missing.join(', ')}.` }
  const repeated = COLUMNS.find((column) => names.indexOf(column) !== names.lastIndexOf(column))
  if (repeated) return { problem: `The column ${repeated} appears more than once.` }

  // Row numbers match what a spreadsheet shows: the header is row 1.
  const filled = lines
    .map((cells, index) => ({ cells, row: index + 2 }))
    .filter(({ cells }) => cells.some((cell) => cell.trim()))
  if (!filled.length) return { problem: 'This file has column names but no loans.' }
  if (filled.length > MAX_ROWS) {
    return { problem: `This file has ${filled.length} rows. The limit is ${MAX_ROWS}. Split it into smaller files.` }
  }

  const rows: LoanRow[] = []
  const errors: RowError[] = []
  const loanRows = new Map<string, number>()
  const borrowers = new Map<string, LoanRow>()

  for (const { cells, row } of filled) {
    if (cells.length !== names.length) {
      errors.push({ row, problems: [
        `Has ${cells.length} values but there are ${names.length} columns. Put quotes around any value that contains a comma.`,
      ] })
      continue
    }

    const problems: string[] = []
    const get = (column: Column) => cells[names.indexOf(column)].trim()
    const requiredText = (column: Column, max: number) => {
      const value = get(column)
      if (!value) problems.push(`${column} is missing.`)
      else if (value.length > max) problems.push(`${column} is longer than ${max} characters.`)
      return value
    }
    const amount = (column: Column) => {
      const value = toPaise(get(column))
      if (value === null) problems.push(`${column} must be an amount in rupees, such as 50000 or 50000.50.`)
      return value ?? 0
    }

    const borrower_ref = requiredText('borrower_ref', 50)
    const borrower_name = requiredText('borrower_name', 120)
    const loan_number = requiredText('loan_number', 50)
    const phone = toPhone(get('phone'))
    if (!phone) problems.push('phone must have 10 digits, with or without +91.')
    const principal_paise = amount('principal')
    const outstanding_paise = amount('outstanding')
    const overdue_paise = amount('overdue')
    const dueText = get('next_due_date')
    const next_due_date = dueText ? toIsoDate(dueText) : null
    if (dueText && !next_due_date) problems.push('next_due_date must be a real date written as YYYY-MM-DD.')

    // These compare values, so they run only when every value made sense.
    if (!problems.length) {
      if (principal_paise === 0) problems.push('principal must be more than 0.')
      if (overdue_paise > outstanding_paise) problems.push('overdue is more than outstanding.')
      const sameLoan = loanRows.get(loan_number)
      if (sameLoan) problems.push(`loan_number is already used on row ${sameLoan}.`)
      const same = borrowers.get(borrower_ref)
      if (same && (same.borrower_name !== borrower_name || same.phone !== phone)) {
        problems.push(`borrower_ref has a different name or phone on row ${same.row}.`)
      }
    }
    if (problems.length) {
      errors.push({ row, problems })
      continue
    }

    const loan: LoanRow = {
      row, borrower_ref, borrower_name, phone: phone!, loan_number,
      principal_paise, outstanding_paise, overdue_paise, next_due_date,
    }
    rows.push(loan)
    loanRows.set(loan_number, row)
    if (!borrowers.has(borrower_ref)) borrowers.set(borrower_ref, loan)
  }
  return { rows, errors }
}
