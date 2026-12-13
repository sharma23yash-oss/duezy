'use client'

import { useState, useTransition, type ChangeEvent } from 'react'
import { formatDate, formatPaise } from '@/lib/format'
import { COLUMNS, MAX_CHARACTERS, MAX_ROWS } from '@/lib/loan-csv'
import { checkCsv, importCsv, type CheckResult, type ImportResult } from './actions'

const loans = (count: number) => `${count} ${count === 1 ? 'loan' : 'loans'}`

export function Uploader() {
  const [file, setFile] = useState<{ name: string; text: string } | null>(null)
  const [check, setCheck] = useState<Exclude<CheckResult, { problem: string }> | null>(null)
  const [done, setDone] = useState<Exclude<ImportResult, { problem: string }> | null>(null)
  const [problem, setProblem] = useState('')
  const [pending, startTransition] = useTransition()

  function choose(event: ChangeEvent<HTMLInputElement>) {
    const picked = event.target.files?.[0]
    event.target.value = '' // lets the same file be picked again after a fix
    if (!picked) return
    setFile(null)
    setCheck(null)
    setDone(null)
    setProblem('')
    if (!picked.name.toLowerCase().endsWith('.csv')) {
      return setProblem('Choose a file ending in .csv. In Excel or Google Sheets, export the sheet as CSV first.')
    }
    if (picked.size > MAX_CHARACTERS) {
      return setProblem('This file is too large. Split it into smaller files.')
    }
    startTransition(async () => {
      try {
        const text = await picked.text()
        const result = await checkCsv(text)
        if ('problem' in result) return setProblem(result.problem)
        setFile({ name: picked.name, text })
        setCheck(result)
      } catch {
        setProblem('We could not check this file. Check your connection and try again.')
      }
    })
  }

  function confirm() {
    if (!file) return
    setProblem('')
    startTransition(async () => {
      try {
        const result = await importCsv(file.name, file.text)
        if ('problem' in result) return setProblem(result.problem)
        setDone(result)
        setCheck(null)
        setFile(null)
      } catch {
        setProblem('We lost the connection. Look at Past uploads before trying again.')
      }
    })
  }

  const valid = check ? check.newCount + check.updateCount : 0

  return (
    <section>
      <p className="muted">
        Use a CSV file with up to {MAX_ROWS.toLocaleString('en-IN')} loans and these columns: {COLUMNS.join(', ')}.
        Nothing is saved until you confirm.
      </p>
      <label className="button">
        {check || done ? 'Choose another file' : 'Choose CSV file'}
        <input className="file" type="file" accept=".csv,text/csv" onChange={choose} disabled={pending} />
      </label>

      <div aria-live="polite">
        {pending && <p className="notice">{check ? 'Importing…' : 'Checking the file…'}</p>}
        {problem && <p className="notice bad">{problem}</p>}
        {done && (
          <p className="notice good">
            Import finished: {done.created} added, {done.updated} updated, {done.skipped} skipped.
          </p>
        )}
      </div>

      {check && file && (
        <>
          <h2>Check before importing</h2>
          <p>
            <strong>{file.name}</strong>: {check.newCount} new, {check.updateCount} to update,{' '}
            {check.errors.length} with problems.
          </p>

          {check.errors.length > 0 && (
            <>
              <h3>Rows that will be skipped</h3>
              <ul className="problems">
                {check.errors.map(({ row, problems }) => (
                  <li key={row}><strong>Row {row}:</strong> {problems.join(' ')}</li>
                ))}
              </ul>
            </>
          )}

          {valid > 0 && (
            <>
              <h3>{valid > check.preview.length ? `First ${check.preview.length} valid loans` : 'Valid loans'}</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Row</th><th>Loan</th><th>Borrower</th>
                      <th className="num">Principal</th><th className="num">Outstanding</th>
                      <th className="num">Overdue</th><th>Next due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {check.preview.map((loan) => (
                      <tr key={loan.row}>
                        <td>{loan.row}</td>
                        <td>{loan.loan_number}</td>
                        <td>{loan.borrower_name}</td>
                        <td className="num">{formatPaise(loan.principal_paise)}</td>
                        <td className="num">{formatPaise(loan.outstanding_paise)}</td>
                        <td className="num">{formatPaise(loan.overdue_paise)}</td>
                        <td>{loan.next_due_date ? formatDate(loan.next_due_date) : 'Not given'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button onClick={confirm} disabled={pending}>Import {loans(valid)}</button>
            </>
          )}
        </>
      )}
    </section>
  )
}
