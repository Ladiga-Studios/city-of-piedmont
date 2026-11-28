'use client';

import '../admin.css';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase-client';

const NO_ACCESS =
  'This account does not have website access. Truck and crew accounts sign in through the Piedmont app.';

export default function AdminLogin() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Sent here by the middleware: signed in, but not a website account.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('denied')) {
      createClient().auth.signOut();
      setError(NO_ACCESS);
    }
  }, []);

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        setError(error.message);
        setLoading(false);
        return;
      }
      const { data: isWeb } = await supabase.rpc('is_web_staff');
      if (!isWeb) {
        await supabase.auth.signOut();
        setError(NO_ACCESS);
        setLoading(false);
      } else {
        router.push('/admin');
        router.refresh();
      }
    } catch {
      setError('Unable to connect. Check your Supabase configuration.');
      setLoading(false);
    }
  }

  return (
    <div className="admin-shell">
      <div className="admin-login">
        <div className="admin-card">
          <h1>Staff Sign In</h1>
          <p className="sub">City of Piedmont administration. Authorized staff only.</p>
          <form onSubmit={handleLogin}>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            </div>
            {error && <span className="err" style={{ color: 'var(--error)', display: 'block', marginBottom: '1rem' }}>{error}</span>}
            <button className="btn btn-primary" type="submit" style={{ width: '100%' }} disabled={loading}>
              {loading ? 'Signing in…' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
