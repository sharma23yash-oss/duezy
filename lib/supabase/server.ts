import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { supabaseEnv } from './env'

// Acts as the signed-in user, so row-level security always applies.
export async function createClient() {
  const store = await cookies()
  const { url, key } = supabaseEnv()

  return createServerClient(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options))
        } catch {
          // Pages cannot set cookies while rendering. proxy.ts does it instead.
        }
      },
    },
  })
}
