import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { supabaseEnv } from '@/lib/supabase/env'

// Keeps the login session fresh. It does not decide who may see a page:
// that is requireRole() in lib/auth.ts, backed by the database rules.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request })
  const { url, key } = supabaseEnv()

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookies, headers) => {
        cookies.forEach(({ name, value }) => request.cookies.set(name, value))
        response = NextResponse.next({ request })
        cookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options))
        Object.entries(headers ?? {}).forEach(([name, value]) => response.headers.set(name, value))
      },
    },
  })
  await supabase.auth.getClaims()

  return response
}

export const config = {
  // Fixed files need no login session.
  matcher: ['/((?!_next/static|_next/image|icons/|icon|apple-icon|manifest.webmanifest|sw.js|offline.html).*)'],
}
