import { createServerClient } from '@supabase/ssr';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';

// The Piedmont app signs in to the same Supabase project and calls the
// /api/admin routes with "Authorization: Bearer <access token>" instead of
// the website's session cookie. Returns that token, or null.
export function bearerToken(authHeader) {
  const m = /^Bearer\s+(.+)$/i.exec(authHeader || '');
  return m ? m[1].trim() : null;
}

// A Supabase client that acts as the user who owns this access token:
// row-level security sees them exactly as it does on the website.
export function createTokenClient(token) {
  const client = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    }
  );
  // Routes call supabase.auth.getUser() with no argument; there is no stored
  // session here, so check the bearer token instead.
  const getUser = client.auth.getUser.bind(client.auth);
  client.auth.getUser = (jwt) => getUser(jwt || token);
  return client;
}

export function createClient() {
  const token = bearerToken(headers().get('authorization'));
  if (token) return createTokenClient(token);

  const cookieStore = cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // called from a Server Component - safe to ignore when middleware refreshes sessions
          }
        },
      },
    }
  );
}
