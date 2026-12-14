import Form from 'next/form'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { TopBar } from '@/app/top-bar'
import { requireRole } from '@/lib/auth'
import { formatIst, formatPaise } from '@/lib/format'
import { CHANNEL, DISPUTE_REASON, DISPUTE_STATUS, OUTCOME, STATUS } from '@/lib/labels'
import { createClient } from '@/lib/supabase/server'
import { UUID } from '@/lib/uuid'
import { PromiseSummary, SHOWN, type PromiseTotal } from './promise-summary'
import type { PromiseRow } from './promises/types'
import { LimitsForm } from './limits-form'
import { LoanTable, type Agent, type Loan, type PauseReason } from './loan-table'

export const metadata = { title: 'Lender dashboard - Duezy' }

const PAGE_SIZE = 25

type Summary = {
  open_loans: number
  overdue_loans: number
  unassigned_loans: number
  outstanding_paise: number
  overdue_paise: number
}
type Limits = { daily_contact_limit: number; weekly_contact_limit: number }
type Contact = {
  id: string
  started_at: string
  channel: keyof typeof CHANNEL
  outcome: keyof typeof OUTCOME
  borrower_name: string
  loan_number: string
  agent_name: string
  dispute_reason: keyof typeof DISPUTE_REASON | null
  dispute_status: keyof typeof DISPUTE_STATUS | null
}

// Reads the filters from the address bar, ignoring anything unexpected.
function readFilters(params: Record<string, string | string[] | undefined>) {
  const get = (name: string) => {
    const value = params[name]
    return typeof value === 'string' ? value.trim() : ''
  }
  const status = get('status')
  const agent = get('agent')
  return {
    q: get('q').slice(0, 100),
    status: Object.hasOwn(STATUS, status) ? status : '',
    agent: agent === 'none' || UUID.test(agent) ? agent : '',
    overdue: get('overdue') === '1' ? '1' : '',
    page: /^[1-9]\d{0,4}$/.test(get('page')) ? Number(get('page')) : 1,
  }
}
type Filters = ReturnType<typeof readFilters>

function linkTo({ page, ...filters }: Filters) {
  const params = new URLSearchParams(Object.entries(filters).filter(([, value]) => value))
  if (page > 1) params.set('page', String(page))
  const query = params.toString()
  return query ? `/lender?${query}` : '/lender'
}

export default async function LenderPage({ searchParams }: PageProps<'/lender'>) {
  await requireRole('lender')
  const filters = readFilters(await searchParams)
  const supabase = await createClient()

  const [summaryResult, loansResult, agentsResult, contactsResult, disputesResult, promiseTotalsResult, limitsResult, ...promiseResults] = await Promise.all([
    supabase.rpc('lender_summary'),
    supabase.rpc('lender_loans', {
      p_search: filters.q,
      p_status: filters.status || null,
      p_agent_id: filters.agent && filters.agent !== 'none' ? filters.agent : null,
      p_unassigned: filters.agent === 'none',
      p_overdue: filters.overdue === '1',
      p_limit: PAGE_SIZE,
      p_offset: (filters.page - 1) * PAGE_SIZE,
    }),
    supabase.from('profiles').select('id, full_name').eq('role', 'agent').eq('active', true).order('full_name'),
    supabase.rpc('recent_contacts', { p_limit: 10 }),
    supabase.from('contact_disputes').select('id', { count: 'exact' }).neq('status', 'resolved').limit(1),
    supabase.rpc('lender_promise_totals'),
    // Row-level security returns only the lender's own organization.
    supabase.from('organizations').select('daily_contact_limit, weekly_contact_limit').single<Limits>(),
    ...SHOWN.map((state) => supabase.rpc('lender_promises', { p_states: [state], p_limit: 5 })),
  ])
  const failed = [
    summaryResult, loansResult, agentsResult, contactsResult, disputesResult, promiseTotalsResult, limitsResult, ...promiseResults,
  ].find((result) => result.error)
  if (failed) throw new Error(`Could not load the dashboard: ${failed.error?.message}`)

  const summary = summaryResult.data as Summary
  const loans = loansResult.data as Loan[]
  const agents = agentsResult.data as Agent[]
  const contacts = contactsResult.data as Contact[]
  const promises = promiseResults.flatMap((result) => result.data as PromiseRow[])

  // For example, the last page emptied after its loans were assigned.
  if (!loans.length && filters.page > 1) redirect(linkTo({ ...filters, page: 1 }))

  const paused = loans.filter((loan) => loan.status === 'paused').map((loan) => loan.id)
  const pausesResult = paused.length ? await supabase.rpc('lender_pause_reasons', { p_loan_ids: paused }) : null
  if (pausesResult?.error) throw new Error(`Could not load the dashboard: ${pausesResult.error.message}`)
  const pauses = (pausesResult?.data ?? []) as PauseReason[]
  const limits = limitsResult.data as Limits

  const total = loans[0]?.total_count ?? 0
  const first = (filters.page - 1) * PAGE_SIZE + 1
  const here = linkTo(filters)
  const filtered = linkTo({ ...filters, page: 1 }) !== '/lender'

  return (
    <>
      <TopBar />
      <main className="page">
        <div className="title-row">
          <h1>Lender dashboard</h1>
          <div className="bulk">
            <Link href="/lender/promises">Promises</Link>
            <Link href="/lender/disputes">Disputes</Link>
            <Link className="button" href="/lender/upload">Upload loans</Link>
          </div>
        </div>

        <dl className="totals">
          <div><dt>Outstanding</dt><dd>{formatPaise(summary.outstanding_paise)}</dd></div>
          <div><dt>Overdue</dt><dd>{formatPaise(summary.overdue_paise)}</dd></div>
          <div><dt>Open loans</dt><dd>{summary.open_loans}</dd></div>
          <div><dt>Loans overdue</dt><dd>{summary.overdue_loans}</dd></div>
          <div><dt>Without an agent</dt><dd>{summary.unassigned_loans}</dd></div>
          <div><dt>Disputes to resolve</dt><dd>{disputesResult.count ?? 0}</dd></div>
        </dl>

        <PromiseSummary totals={promiseTotalsResult.data as PromiseTotal[]} promises={promises} />

        <h2>Loans</h2>
        <Form className="filters" action="/lender" key={`filters ${here}`}>
          <label>
            Borrower or loan number
            <input name="q" type="search" defaultValue={filters.q} maxLength={100} />
          </label>
          <label>
            Status
            <select name="status" defaultValue={filters.status}>
              <option value="">All</option>
              {Object.entries(STATUS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>
            Agent
            <select name="agent" defaultValue={filters.agent}>
              <option value="">All</option>
              <option value="none">No agent</option>
              {agents.map(({ id, full_name }) => <option key={id} value={id}>{full_name}</option>)}
            </select>
          </label>
          <label className="check">
            <input name="overdue" type="checkbox" value="1" defaultChecked={filters.overdue === '1'} />
            Overdue only
          </label>
          <button>Apply filters</button>
          {filtered && <Link href="/lender">Clear filters</Link>}
        </Form>

        {loans.length === 0 ? (
          <p className="notice">
            {filtered ? 'No loans match these filters.' : 'No loans yet. Upload a CSV file to add some.'}
          </p>
        ) : (
          <>
            <LoanTable key={`loans ${here}`} loans={loans} agents={agents} pauses={pauses} />
            <nav className="pager" aria-label="Loan pages">
              <span>Showing {first} to {first + loans.length - 1} of {total}</span>
              {filters.page > 1 && <Link href={linkTo({ ...filters, page: filters.page - 1 })}>Previous</Link>}
              {first + loans.length - 1 < total && (
                <Link href={linkTo({ ...filters, page: filters.page + 1 })}>Next</Link>
              )}
            </nav>
          </>
        )}

        <h2>Contact limits</h2>
        <p className="muted">
          The most times one borrower can be contacted, across all their loans with you. Every contact counts,
          including unanswered ones. Days start at midnight and weeks on Monday, IST.
        </p>
        <LimitsForm daily={limits.daily_contact_limit} weekly={limits.weekly_contact_limit} />

        <h2>Recent contacts</h2>
        {contacts.length === 0 ? (
          <p className="muted">No contacts yet. They appear here when an agent starts one.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>When</th><th>Borrower</th><th>Loan</th><th>Agent</th><th>Type</th><th>Outcome</th><th>Dispute</th></tr>
              </thead>
              <tbody>
                {contacts.map((contact) => (
                  <tr key={contact.id}>
                    <td className="nowrap">{formatIst(contact.started_at)}</td>
                    <td>{contact.borrower_name}</td>
                    <td className="nowrap">{contact.loan_number}</td>
                    <td>{contact.agent_name}</td>
                    <td>{CHANNEL[contact.channel]}</td>
                    <td>{OUTCOME[contact.outcome]}</td>
                    <td>
                      {contact.dispute_reason && contact.dispute_status ? (
                        <>
                          <strong className={contact.dispute_status === 'resolved' ? undefined : 'error'}>
                            {DISPUTE_REASON[contact.dispute_reason]}
                          </strong>
                          <div className="muted">{DISPUTE_STATUS[contact.dispute_status]}</div>
                        </>
                      ) : <span className="muted">None</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </>
  )
}
