import { signOut } from '@/app/login/actions'
import { requireRole, type Role } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

type Table = 'organizations' | 'profiles' | 'loans'

// Starter home page for each role. The counts come through row-level
// security, so they show what this login is really allowed to see.
export async function RoleHome({ role, title, counts }: {
  role: Role
  title: string
  counts: [label: string, table: Table][]
}) {
  const profile = await requireRole(role)
  const supabase = await createClient()
  const rows = await Promise.all(
    counts.map(async ([label, table]) => {
      const { count, error } = await supabase.from(table).select('id', { count: 'exact', head: true })
      if (error) throw new Error(`Could not count ${table}`)
      return { label, count }
    }),
  )

  return (
    <>
      <header className="topbar">
        <span className="brand">Duezy</span>
        <form action={signOut}><button className="quiet">Sign out</button></form>
      </header>
      <main className="page">
        <h1>{title}</h1>
        <p className="muted">Signed in as {profile.full_name} ({role})</p>
        <dl className="facts">
          {rows.map(({ label, count }) => (
            <div key={label}><dt>{label}</dt><dd>{count}</dd></div>
          ))}
        </dl>
      </main>
    </>
  )
}
