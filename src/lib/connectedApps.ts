import { pickActiveSplit } from './rotation.js';

/**
 * Apps a user can link to their Van Training account. An app can only read,
 * and only after the user taps Allow on /connect/<app>.
 */
export const CONNECTABLE_APPS = {
  kenso: {
    name: 'KENSO',
    /** The only address a code is ever sent to. */
    redirectUri: 'nutricast://integrations/van-training',
    logo: '/icons/kenso.png',
    reads: [
      'Your split: its days, exercises, sets and rep ranges',
      'The workouts you log: when, which day, the exercises, how many sets and how close to failure',
    ],
    never: 'It never sees your password, your notes or the weights you lift, and it can’t change anything here.',
  },
} as const;

export type ConnectableApp = keyof typeof CONNECTABLE_APPS;

export function isConnectableApp(value: unknown): value is ConnectableApp {
  return typeof value === 'string' && Object.hasOwn(CONNECTABLE_APPS, value);
}

/** A SHA-256 hash in base64url, which is what an app sends as its challenge. */
export function isCodeChallenge(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
}

/** Where the browser goes after Allow (with a code) or Cancel (with an error). */
export function appReturnUrl(app: ConnectableApp, state: string, result: { code: string } | { error: string }): string {
  return `${CONNECTABLE_APPS[app].redirectUri}?${new URLSearchParams({ ...result, state }).toString()}`;
}

/**
 * Where to go after logging in, or after making a split along the way. Only the connect pages may be asked for, so a
 * link to the login page can't send anyone anywhere else.
 */
export function nextPath(search: string, fallback = '/'): string {
  const next = new URLSearchParams(search).get('next') ?? '';
  return /^\/connect\/[a-z]+(\?[^#\\]*)?$/.test(next) ? next : fallback;
}

/** The app being linked, when this page is a step of that. */
export function connectingAppName(search: string): string | null {
  const app = /^\/connect\/([a-z]+)/.exec(nextPath(search))?.[1];
  return isConnectableApp(app) ? CONNECTABLE_APPS[app].name : null;
}

/** A page of the split builder that still knows where to go back to. */
export function withNext(path: string, search: string): string {
  const next = nextPath(search, '');
  return next ? `${path}${path.includes('?') ? '&' : '?'}next=${encodeURIComponent(next)}` : path;
}

/** After saving a split: back to the link, with the new split picked, or to the fallback. */
export function pathAfterSplit(search: string, splitId: string, fallback: string): string {
  const next = nextPath(search, '');
  if (!next) return fallback;
  const [path, query = ''] = next.split('?');
  const params = new URLSearchParams(query);
  params.set('split', splitId);
  return `${path}?${params.toString()}`;
}

/** Imported history sits in a split of its own that nobody trains. */
export function isImportSplit(name: string): boolean {
  return name.trim().toLowerCase() === 'import split';
}

/**
 * The split a linked app hears about: the one picked while linking, until a
 * later workout shows they moved on to another.
 */
export function linkedSplit<T extends { id: string; name: string; isPreferred?: boolean }>(
  splits: T[],
  pickedId: string | null,
  linkedAt: string,
  sessions: Array<{ splitName: string; savedAt: string }>,
): T | null {
  const since = sessions.filter((session) => new Date(session.savedAt) > new Date(linkedAt));
  const trained = splits.find((split) => split.name === since.at(-1)?.splitName);
  return trained ?? splits.find((split) => split.id === pickedId) ?? pickActiveSplit(splits, sessions);
}
