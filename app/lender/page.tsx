import { RoleHome } from '@/app/role-home'

export default function LenderPage() {
  return <RoleHome role="lender" title="Lender dashboard" counts={[['Loans visible to you', 'loans']]} />
}
