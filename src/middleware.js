import { createServerClient } from '@supabase/ssr';
import { NextResponse } from 'next/server';

// Website admin is for accounts with the 'web' role in public.staff.
// The Piedmont app shares this Supabase project, so truck drivers and crews
// have logins too; they must not reach /admin or /api/admin.
// The database enforces the same rule (public.is_web_staff() in the RLS
// policies); this check covers the service-role API routes and the pages.

export async function middleware(request) {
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
