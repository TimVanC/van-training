import type { VercelRequest, VercelResponse } from '@vercel/node';

/**
 * Forwards /neon-auth/* to Neon's auth service, so the login cookie is set on this
 * site's own domain instead of neon.tech. Safari blocks cookies from other domains,
 * which matters most in the Home Screen app. Modelled on the proxy inside Neon's own
 * server kit (@neon/auth/server): only a short list of headers go upstream (a plain
 * rewrite also forwards x-forwarded-host, which Neon rejects as an invalid hostname),
 * and only Neon's own cookies are passed along.
 *
 * Reached through vercel.json: /neon-auth/(.*) -> /api/app?route=neonAuth&path=$1
 * Part of docs/neon-migration-plan.md (Phase 1). Not used by the live app yet.
 */

// Neon project "van-training", branch "rehearsal". Moves to an env var once this graduates past the test.
const NEON_AUTH_URL =
  process.env.NEON_AUTH_URL ??
  'https://ep-frosty-sun-awjxzejw.neonauth.c-12.us-east-1.aws.neon.tech/neondb/auth';

const COOKIE_PREFIX = '__Secure-neon-auth';
const FORWARD_REQUEST_HEADERS = ['user-agent', 'authorization', 'referer', 'content-type', 'x-neon-client-info'];
const FORWARD_RESPONSE_HEADERS = ['content-type', 'set-auth-jwt', 'set-auth-token', 'x-neon-ret-request-id'];

function header(req: VercelRequest, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

function originOf(req: VercelRequest): string {
  const origin = header(req, 'origin');
  if (origin) return origin;
  const referer = header(req, 'referer');
  if (referer) return referer.split('/').slice(0, 3).join('/');
  return `https://${header(req, 'host') ?? ''}`;
}

function neonCookies(req: VercelRequest): string {
  return (header(req, 'cookie') ?? '')
    .split(';')
    .map((c) => c.trim())
    .filter((c) => c.startsWith(COOKIE_PREFIX))
    .join('; ');
}

/** Make an upstream cookie first-party: no Domain, no Partitioned, SameSite=Lax, Secure. */
function firstPartyCookie(setCookie: string): string {
  const [nameValue, ...attrs] = setCookie.split(';').map((p) => p.trim());
  const kept = attrs.filter((a) => {
    const key = a.split('=')[0].toLowerCase();
    return key !== 'domain' && key !== 'partitioned' && key !== 'samesite' && key !== 'secure';
  });
  return [nameValue, ...kept, 'SameSite=Lax', 'Secure'].join('; ');
}

function upstreamUrl(req: VercelRequest): string {
  const rawPath = Array.isArray(req.query.path) ? req.query.path.join('/') : (req.query.path ?? '');
  const path = String(rawPath).replace(/^\/+/, '');
  const url = new URL(`${NEON_AUTH_URL}/${path}`);
  for (const [key, value] of Object.entries(req.query)) {
    if (key === 'route' || key === 'path') continue;
    for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, v);
  }
  return url.toString();
}

function requestBody(req: VercelRequest): string | undefined {
  if (req.method === 'GET' || req.method === 'HEAD' || req.body == null) return undefined;
  if (typeof req.body === 'string') return req.body;
  if (Buffer.isBuffer(req.body)) return req.body.toString('utf8');
  const type = header(req, 'content-type') ?? '';
  if (type.includes('application/x-www-form-urlencoded')) {
    return new URLSearchParams(req.body as Record<string, string>).toString();
  }
  return JSON.stringify(req.body);
}

export default async function neonAuthProxy(req: VercelRequest, res: VercelResponse): Promise<void> {
  const headers = new Headers();
  for (const name of FORWARD_REQUEST_HEADERS) {
    const value = header(req, name);
    if (value) headers.set(name, value);
  }
  headers.set('Origin', originOf(req));
  const cookies = neonCookies(req);
  if (cookies) headers.set('Cookie', cookies);
  headers.set('x-neon-auth-middleware', 'true');

  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl(req), {
      method: req.method,
      headers,
      body: requestBody(req),
      redirect: 'manual',
    });
  } catch (err) {
    res.status(502).json({ error: 'Could not reach the auth service', detail: String(err) });
    return;
  }

  for (const name of FORWARD_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  const location = upstream.headers.get('location');
  if (location) res.setHeader('location', location);
  const setCookies = upstream.headers.getSetCookie();
  if (setCookies.length) res.setHeader('Set-Cookie', setCookies.map(firstPartyCookie));
  res.setHeader('Cache-Control', 'no-store');

  res.status(upstream.status).send(Buffer.from(await upstream.arrayBuffer()));
}
