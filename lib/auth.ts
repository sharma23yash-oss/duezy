import 'server-only'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { createClient } from './supabase/server'

export type Role = 'admin' | 'lender' | 'agent' | 'borrower'
export type Profile = { id: string; role: Role; full_name: string; active: boolean }

// The signed-in person's profile, or null if signed out, missing or deactivated.
export const getProfile = cache(async (): Promise<Profile | null> => {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data, error } = await supabase
    .from('profiles')
    .select('id, role, full_name, active')
    .eq('id', user.id)
    .maybeSingle<Profile>()
  if (error) throw new Error(`Could not load profile: ${error.message}`)
  return data?.active ? data : null
})

// Call first in every protected page and action.
export async function requireRole(role: Role): Promise<Profile> {
  const profile = await getProfile()
  if (!profile) redirect('/login')
  if (profile.role !== role) redirect(`/${profile.role}`)
  return profile
}
