// Phase 1 of docs/neon-migration-plan.md: does a Neon sign-in stay signed in on iPhone,
// including inside a Home Screen app? Two login clients run side by side:
//   direct  - talks straight to Neon's auth URL, so its cookie sits on neon.tech
//             (a third-party domain, which Safari tends to block)
//   proxied - talks to /neon-auth on this site, which vercel.json forwards to Neon,
//             so its cookie sits on this site's own domain
// Nothing on this page touches Supabase or the live app. Throwaway: delete after Phase 1.
import { createAuthClient } from '@neon/neon-js/auth';
import { SupabaseAuthAdapter } from '@neon/neon-js/auth/vanilla/adapters';

// Neon project "van-training", branch "rehearsal" (test data only).
const NEON_AUTH_URL =
  'https://ep-frosty-sun-awjxzejw.neonauth.c-12.us-east-1.aws.neon.tech/neondb/auth';

// Data service for the same test copy. Only ever called with the signed-in person's token.
const NEON_DATA_API_URL =
  'https://ep-frosty-sun-awjxzejw.apirest.c-12.us-east-1.aws.neon.tech/neondb/rest/v1';

type Mode = 'direct' | 'proxied';
const MODES: Mode[] = ['proxied', 'direct'];

const clients = {
  direct: createAuthClient(NEON_AUTH_URL, {
    adapter: SupabaseAuthAdapter({ fetchOptions: { credentials: 'include' } }),
  }),
  proxied: createAuthClient(`${location.origin}/neon-auth`, {
    adapter: SupabaseAuthAdapter(),
  }),
};

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const emailInput = $<HTMLInputElement>('email');
const passwordInput = $<HTMLInputElement>('password');
const logEl = $<HTMLPreElement>('log');

function log(line: string) {
  const stamp = new Date().toLocaleTimeString();
  logEl.textContent = `${stamp}  ${line}\n${logEl.textContent ?? ''}`.slice(0, 4000);
}

function sinceKey(mode: Mode) {
  return `neon-test:signed-in-at:${mode}`;
}

function describeAge(iso: string | null): string {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}

function decodeClaims(token: string | undefined): Record<string, unknown> | null {
  if (!token) return null;
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload));
  } catch {
    return null;
  }
}

async function refresh(mode: Mode, force = false) {
  const card = $<HTMLDivElement>(`card-${mode}`);
  const status = card.querySelector('.status') as HTMLElement;
  const detail = card.querySelector('.detail') as HTMLElement;
  status.textContent = 'Checking…';
  status.className = 'status';
  try {
    const { data, error } = await clients[mode].getSession({ forceFetch: force });
    if (error) throw error;
    const session = data.session;
    if (session?.user) {
      const since = localStorage.getItem(sinceKey(mode));
      const claims = decodeClaims(session.access_token);
      status.textContent = `Signed in as ${session.user.email}`;
      status.className = 'status ok';
      detail.textContent = [
        since ? `Signed in for ${describeAge(since)} (since ${new Date(since).toLocaleString()})` : '',
        claims ? `Token OK: role ${String(claims.role)}, has email ${claims.email ? 'yes' : 'no'}` : 'No token',
      ]
        .filter(Boolean)
        .join('\n');
    } else {
      status.textContent = 'Not signed in';
      status.className = 'status bad';
      const since = localStorage.getItem(sinceKey(mode));
      detail.textContent = since
        ? `Was signed in ${describeAge(since)} ago, and the session is now gone.`
        : '';
    }
  } catch (err) {
    status.textContent = 'Error';
    status.className = 'status bad';
    detail.textContent = err instanceof Error ? err.message : String(err);
  }
}

async function refreshAll(force = false) {
  await Promise.all(MODES.map((m) => refresh(m, force)));
  await showMyData();
}

/** Read the signed-in person's own rows through the data service, using their token. */
async function showMyData() {
  const el = $<HTMLDivElement>('mydata');
  const { data } = await clients.proxied.getSession();
  const token = data.session?.access_token;
  if (!token) {
    el.textContent = '';
    return;
  }
  try {
    const get = async (path: string) => {
      const res = await fetch(`${NEON_DATA_API_URL}/${path}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
      return (await res.json()) as Array<Record<string, unknown>>;
    };
    const [sessions, splits] = await Promise.all([
      get('sessions?select=id,date&order=date.desc'),
      get('splits?select=name'),
    ]);
    const last = sessions[0]?.date ? new Date(String(sessions[0].date)).toLocaleDateString() : 'none';
    el.textContent =
      `Your data on the Neon copy: ${sessions.length} workouts (latest ${last}), ` +
      `${splits.length} splits${splits.length ? `: ${splits.map((s) => s.name).join(', ')}` : ''}`;
  } catch (err) {
    el.textContent = `Could not read data: ${err instanceof Error ? err.message : String(err)}`;
  }
}

async function authPost(path: string, body: unknown): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`/neon-auth/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let message = text;
  try {
    message = (JSON.parse(text) as { message?: string }).message ?? text;
  } catch {
    /* plain text */
  }
  return { ok: res.ok, message };
}

/** For accounts copied from Supabase: they have no password until one is set by email link. */
async function sendSetPasswordLink() {
  const email = emailInput.value.trim();
  if (!email) {
    log('Enter your Van Training email first.');
    return;
  }
  const { ok, message } = await authPost('request-password-reset', {
    email,
    redirectTo: `${location.origin}/neon-test.html`,
  });
  log(ok ? 'If that email has an account, a set-password link is on its way. Open it on this phone.' : `Could not send the link: ${message}`);
}

const resetToken = new URLSearchParams(location.search).get('token');

async function setNewPassword() {
  const newPassword = passwordInput.value;
  if (!resetToken || newPassword.length < 8) {
    log('Type a new password of at least 8 characters in the password box first.');
    return;
  }
  const { ok, message } = await authPost('reset-password', { newPassword, token: resetToken });
  if (!ok) {
    log(`Could not set the password: ${message}`);
    return;
  }
  history.replaceState(null, '', '/neon-test.html');
  $('reset-row').hidden = true;
  log('Password set. Now enter your email and that password, and tap "Sign in".');
}

async function signUp() {
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  if (!email || password.length < 8) {
    log('Enter an email and a password of at least 8 characters.');
    return;
  }
  const { error } = await clients.proxied.signUp({
    email,
    password,
    options: { data: { name: email.split('@')[0] } },
  });
  if (error) {
    log(`Create account failed: ${error.message}`);
    return;
  }
  log('Test account created. Now tap "Sign in".');
}

async function signIn() {
  const email = emailInput.value.trim();
  const password = passwordInput.value;
  if (!email || !password) {
    log('Enter the email and password first.');
    return;
  }
  for (const mode of MODES) {
    const { error } = await clients[mode].signInWithPassword({ email, password });
    if (error) {
      log(`${mode}: sign-in failed: ${error.message}`);
    } else {
      localStorage.setItem(sinceKey(mode), new Date().toISOString());
      log(`${mode}: signed in`);
    }
  }
  passwordInput.value = '';
  await refreshAll(true);
}

async function signOut() {
  for (const mode of MODES) {
    const { error } = await clients[mode].signOut();
    log(error ? `${mode}: sign-out failed: ${error.message}` : `${mode}: signed out`);
    localStorage.removeItem(sinceKey(mode));
  }
  await refreshAll(true);
}

const standalone =
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;
$('where').textContent = standalone
  ? 'Running as a Home Screen app ✓'
  : 'Running in the browser. For the real test, add this page to your Home Screen and open it from the icon.';

$('btn-signup').addEventListener('click', () => void signUp());
$('btn-signin').addEventListener('click', () => void signIn());
$('btn-signout').addEventListener('click', () => void signOut());
$('btn-check').addEventListener('click', () => void refreshAll(true));
$('btn-link').addEventListener('click', () => void sendSetPasswordLink());
$('btn-setpw').addEventListener('click', () => void setNewPassword());
if (resetToken) {
  $('reset-row').hidden = false;
  log('Set-password link opened. Type a new password in the password box, then tap "Set new password".');
}
if (new URLSearchParams(location.search).get('error')) {
  log('That set-password link is invalid or has expired. Send a new one.');
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void refreshAll(true);
});

void refreshAll(true);
