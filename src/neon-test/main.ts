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
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void refreshAll(true);
});

void refreshAll(true);
