import Link from 'next/link'
import { RoleHome } from '@/app/role-home'

export default function LenderPage() {
  return (
    <RoleHome role="lender" title="Lender dashboard" counts={[['Loans visible to you', 'loans']]}>
      <Link className="button" href="/lender/upload">Upload loans</Link>
    </RoleHome>
  )
}
