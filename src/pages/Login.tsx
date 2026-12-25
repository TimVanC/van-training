import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { connectingAppName, nextPath } from '../lib/connectedApps';
import { supabase } from '../utils/supabaseClient';

function Login(): React.JSX.Element {
  const navigate = useNavigate();
  const { search } = useLocation();
  const connecting = connectingAppName(search);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleLogin(e: React.FormEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    setLoading(false);
    if (signInError) {
      setError(signInError.message);
      return;
    }

    navigate(nextPath(search));
  }

  return (
    <div className="page">
      <div className="auth-card">
        <h1>Login</h1>
        {connecting && <p className="auth-connecting">Sign in to connect Van Training to {connecting}.</p>}
        <form onSubmit={handleLogin} className="input-group">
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
          <Link to="/forgot-password" className="auth-forgot-link">
            Forgot password?
          </Link>
          <button className="auth-submit-button" type="submit" disabled={loading}>
            {loading ? 'Logging in...' : 'Login'}
          </button>
        </form>
        {error ? <p className="auth-error">{error}</p> : null}
        <p className="auth-footer-link">
          Need an account? <Link to={`/signup${search}`}>Sign up</Link>
        </p>
        <p className="auth-legal">
          Van Training is operated by Vanhaus. <Link to="/terms">Terms</Link> · <Link to="/privacy">Privacy Policy</Link>
        </p>
      </div>
    </div>
  );
}

export default Login;
