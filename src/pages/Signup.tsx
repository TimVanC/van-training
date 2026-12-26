import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { connectingAppName } from '../lib/connectedApps';
import { supabase } from '../utils/supabaseClient';

function Signup(): React.JSX.Element {
  const navigate = useNavigate();
  const { search } = useLocation();
  const connecting = connectingAppName(search);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSignup(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          invite_code: inviteCode.trim(),
        }),
      });

      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? 'Signup failed');
        setLoading(false);
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (signInError) {
        // Account was created but auto-login failed — fall back to login screen.
        navigate(`/login${search}`);
      }
      // Signed in: App moves on by itself, and until then this stays as it is.
    } catch {
      setError('Signup failed');
      setLoading(false);
    }
  }

  return (
    <div className="page">
      <div className="auth-card">
        <h1>Sign Up</h1>
        {connecting && <p className="auth-connecting">Create your account, then connect it to {connecting}.</p>}
        <form onSubmit={handleSignup} className="input-group">
          <label className="input-label">
            Email
            <input
              className="input-field"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={loading}
            />
          </label>
          <label className="input-label">
            Password
            <input
              className="input-field"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              disabled={loading}
            />
          </label>
          <label className="input-label">
            Invite code
            <input
              className="input-field"
              type="text"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              required
              disabled={loading}
            />
          </label>
          <button className="auth-submit-button" type="submit" disabled={loading} aria-busy={loading}>
            {loading && <span className="button-spinner" aria-hidden />}
            {loading ? 'Creating account…' : 'Sign Up'}
          </button>
        </form>
        {error ? <p className="auth-error">{error}</p> : null}
        <p className="auth-footer-link">
          Already have an account? <Link to={`/login${search}`}>Login</Link>
        </p>
      </div>
    </div>
  );
}

export default Signup;
