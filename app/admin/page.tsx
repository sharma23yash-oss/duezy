import { RoleHome } from '@/app/role-home'

export default function AdminPage() {
  return (
    <RoleHome
      role="admin"
      title="Admin"
      counts={[['Lenders', 'organizations'], ['User accounts', 'profiles'], ['Loans visible to you', 'loans']]}
    />
  )
}
