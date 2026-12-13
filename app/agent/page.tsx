import { RoleHome } from '@/app/role-home'

export default function AgentPage() {
  return <RoleHome role="agent" title="Assigned loans" counts={[['Loans visible to you', 'loans']]} />
}
