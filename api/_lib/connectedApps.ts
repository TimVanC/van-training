import { createHash, randomBytes } from 'node:crypto';

/** Long enough to get back to the other app, short enough to be useless later. */
export const CODE_LIFETIME_MS = 5 * 60 * 1000;

/** How far back an app may read, and how many workouts at most. */
export const MAX_LOOKBACK_DAYS = 90;
export const MAX_SESSIONS = 200;

export function newSecret(): string {
  return randomBytes(32).toString('base64url');
}

/** Codes and keys are random, so a plain hash is enough to store them safely. */
export function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

/** The challenge that belongs to a verifier (PKCE, S256). */
export function challengeFor(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

/** The first moment to read from: what the app asked for, within the limit. */
export function readFrom(since: unknown, now: Date): Date {
  const earliest = new Date(now.getTime() - MAX_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  const asked = typeof since === 'string' ? new Date(since) : earliest;
  return Number.isNaN(asked.getTime()) || asked < earliest ? earliest : asked;
}

/** "Bench press, 3 sets": in the order they were done. */
export function setsPerExercise(names: ReadonlyArray<string | null>): Array<{ name: string; sets: number }> {
  const counts = new Map<string, number>();
  for (const name of names) {
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, sets]) => ({ name, sets }));
}
