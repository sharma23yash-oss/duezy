'use server'

import { redirect } from 'next/navigation'
import { getProfile } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export type LoginState = { error: string; email: string } | null

export async function signIn(_previous: LoginState, form: FormData): Promise<LoginState> {
  const email = String(form.get('email') ?? '').trim()
  const password = String(form.get('password') ?? '')

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) {
    const message =
      error.code === 'invalid_credentials'
        ? 'That email and password do not match. Check both and try again.'
        : error.status === 429
          ? 'Too many attempts. Wait a few minutes and try again.'
          : 'We could not sign you in. Try again in a moment.'
    return { error: message, email }
  }

  const profile = await getProfile()
  if (!profile) {
    await supabase.auth.signOut({ scope: 'local' })
    return { error: 'This account does not have access to Duezy. Contact your admin.', email }
  }
  redirect(`/${profile.role}`)
}

export async function signOut() {
  const supabase = await createClient()
  await supabase.auth.signOut({ scope: 'local' })
  redirect('/login')
}
