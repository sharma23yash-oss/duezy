import { RoleHome } from '@/app/role-home'

export default function BorrowerPage() {
  return <RoleHome role="borrower" title="Your loans" counts={[['Loans visible to you', 'loans']]} />
}
