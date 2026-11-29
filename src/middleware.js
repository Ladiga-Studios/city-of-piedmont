import { createServerClient } from '@supabase/ssr';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

// Website admin is for accounts with the 'web' role in public.staff.
// The Piedmont app shares this Supabase project, so truck drivers and crews
// have logins too; they must not reach /admin or /api/admin.
// The database enforces the same rule (public.is_web_staff() in the RLS
// policies); this check covers the service-role API routes and the pages.

// The Piedmont app sends its Supabase access token as a Bearer header on
// /api/admin calls (no cookies in the app). Same web-role check.
async function checkAppToken(token) {
  const supabase = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }
  );
  const { data: { user } } = await supabase.auth.getUser(token);
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  const { data: isWeb, error } = await supabase.rpc('is_web_staff');
  if (error || !isWeb) {
    return NextResponse.json({ error: 'This account does not have website access.' }, { status: 403 });
  }
  return NextResponse.next();
}

export async function middleware(request) {
  const auth = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') || '');
  if (auth && request.nextUrl.pathname.startsWith('/api/admin')) {
    return checkAppToken(auth[1].trim());
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;
  const isApi = path.startsWith('/api/admin');
  if (path === '/admin/login') return response;

  if (!user) {
    if (isApi) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
    const url = request.nextUrl.clone();
    url.pathname = '/admin/login';
    return NextResponse.redirect(url);
  }

  const { data: isWeb, error } = await supabase.rpc('is_web_staff');
  if (error || !isWeb) {
    if (isApi) return NextResponse.json({ error: 'This account does not have website access.' }, { status: 403 });
    const url = request.nextUrl.clone();
    url.pathname = '/admin/login';
    url.search = '?denied=1';
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ['/admin/:path*', '/api/admin/:path*'],
};
