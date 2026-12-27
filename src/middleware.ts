import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

import {
  createLoginPass,
  isLoginPass,
  LOGIN_PASS_COOKIE,
  LOGIN_PASS_SECONDS,
  sessionIdOf,
} from '@/lib/auth/login-pass'

/** What a session that still owes a login code may open. */
const OPEN_BEFORE_CODE = ['/verify', '/privacy', '/auth/callback', '/api/login/send', '/api/login/verify']

export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()

  // getUser() transparently refreshes an expired access token, which
  // ROTATES the refresh token and writes the new cookies onto
  // `supabaseResponse` via setAll() above. Any response we return in
  // place of `supabaseResponse` (every redirect / JSON branch below)
  // is a fresh object that does NOT carry those Set-Cookie headers, so
  // the rotated token never reaches the browser. The next request then
  // replays the old, now-consumed refresh token, the refresh fails, and
  // the session wedges — the user gets a broken reload after idling and
  // can only recover by manually clearing cookies (issue #288). Copy the
  // refreshed cookies onto whatever response we hand back to fix that.
  const withRefreshedCookies = <T extends NextResponse>(response: T): T => {
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      response.cookies.set(cookie)
    })
    return response
  }

  // A right password is only the first step: until the emailed code (and
  // the authenticator app, if they use one) is done, everything leads to
  // /verify. The database enforces the same rule by itself (migration 069).
  const path = request.nextUrl.pathname
  if (user) {
    const { data: { session } } = await supabase.auth.getSession()
    const sessionId = sessionIdOf(session?.access_token)
    const pass = request.cookies.get(LOGIN_PASS_COOKIE)?.value
    let finished = !!sessionId && (await isLoginPass(pass, sessionId))
    if (!finished) {
      const { data: state, error } = await supabase.rpc('login_state')
      // PGRST202: migration 069 hasn't been run, so there are no codes yet.
      if (error && error.code !== 'PGRST202') {
        // Let it through: the database refuses the data if a step is missing.
        console.error('[middleware] login_state failed:', error.message)
        finished = true
      } else {
        finished = !state?.email && !state?.app
        const newPass = finished && sessionId ? await createLoginPass(sessionId) : null
        if (newPass) {
          supabaseResponse.cookies.set(LOGIN_PASS_COOKIE, newPass, {
            httpOnly: true,
            sameSite: 'lax',
            secure: request.nextUrl.protocol === 'https:',
            path: '/',
            maxAge: LOGIN_PASS_SECONDS,
          })
        }
      }
    }

    if (!finished && !OPEN_BEFORE_CODE.includes(path)) {
      if (path.startsWith('/api/')) {
        return withRefreshedCookies(
          NextResponse.json({ error: 'Login not finished' }, { status: 403 })
        )
      }
      const url = request.nextUrl.clone()
      const inviteToken = request.nextUrl.searchParams.get('invite')
      const next =
        path === '/login' || path === '/signup' || path === '/forgot-password' || path === '/'
          ? inviteToken ? `/join/${encodeURIComponent(inviteToken)}` : '/dashboard'
          : path + request.nextUrl.search
      url.pathname = '/verify'
      url.search = ''
      url.searchParams.set('next', next)
      return withRefreshedCookies(NextResponse.redirect(url))
    }
    if (finished && path === '/verify') {
      const url = request.nextUrl.clone()
      url.pathname = '/dashboard'
      url.search = ''
      return withRefreshedCookies(NextResponse.redirect(url))
    }
  }

  // Auth pages - redirect to dashboard if already logged in.
  // Exception: when an invite token is in the query string we
  // send the already-signed-in user to /join/<token> instead so
  // they can accept the invitation in one click. Without this,
  // a forwarded invite link to someone who's already signed in
  // would silently drop them on /dashboard.
  if (user && (
    request.nextUrl.pathname === '/login' ||
    request.nextUrl.pathname === '/signup' ||
    request.nextUrl.pathname === '/forgot-password'
  )) {
    const url = request.nextUrl.clone()
    const inviteToken = request.nextUrl.searchParams.get('invite')
    if (
      inviteToken &&
      (request.nextUrl.pathname === '/login' ||
        request.nextUrl.pathname === '/signup')
    ) {
      url.pathname = `/join/${encodeURIComponent(inviteToken)}`
      url.search = ''
    } else {
      url.pathname = '/dashboard'
      url.search = ''
    }
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Protected pages - redirect to login if not authenticated
  // Every top-level route under src/app/(dashboard)/ belongs here —
  // middleware.test.ts reads that directory and fails on a missing one.
  const protectedPaths = ['/dashboard', '/inbox', '/contacts', '/pipelines', '/broadcasts', '/automations', '/flows', '/agents', '/notifications', '/settings', '/clients', '/rules', '/verify']
  if (!user && protectedPaths.some(path => request.nextUrl.pathname.startsWith(path))) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // Claude sends people here to connect; after logging in they come back.
  if (!user && path === '/connect-claude') {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.search = ''
    url.searchParams.set('next', path + request.nextUrl.search)
    return withRefreshedCookies(NextResponse.redirect(url))
  }

  // API routes that need auth (not webhooks)
  if (!user && request.nextUrl.pathname.startsWith('/api/whatsapp/') &&
      !request.nextUrl.pathname.includes('/webhook')) {
    return withRefreshedCookies(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    )
  }

  return supabaseResponse
}

export const config = {
  matcher: [
    // Pictures are skipped, but never an API path that merely ends like one.
    '/((?!_next/static|_next/image|favicon.ico|(?!api/).*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
}
