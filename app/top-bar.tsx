import Link from 'next/link'
import { signOut } from '@/app/login/actions'

export function TopBar() {
  return (
    <header className="topbar">
      <Link className="brand" href="/">Duezy</Link>
      <form action={signOut}><button>Sign out</button></form>
    </header>
  )
}
