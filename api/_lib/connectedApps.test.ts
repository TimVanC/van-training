import { describe, expect, it } from 'vitest';
import { challengeFor, hashSecret, MAX_LOOKBACK_DAYS, newSecret, readFrom, setsPerExercise } from './connectedApps';

describe('connected app secrets', () => {
  it('matches the PKCE example of RFC 7636', () => {
    expect(challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('never repeats a secret and never stores it as it is', () => {
    const secret = newSecret();
    expect(secret).toHaveLength(43);
    expect(newSecret()).not.toBe(secret);
    expect(hashSecret(secret)).not.toContain(secret);
  });
});

describe('readFrom', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  it('keeps a recent date and limits an old or unreadable one', () => {
    expect(readFrom('2026-12-01T00:00:00Z', now).toISOString()).toBe('2026-12-01T00:00:00.000Z');
    const limit = new Date(now.getTime() - MAX_LOOKBACK_DAYS * 86_400_000).toISOString();
    expect(readFrom('2020-01-01', now).toISOString()).toBe(limit);
    expect(readFrom('nonsense', now).toISOString()).toBe(limit);
    expect(readFrom(undefined, now).toISOString()).toBe(limit);
  });
});

describe('setsPerExercise', () => {
  it('counts the sets of each exercise, in the order they were done', () => {
    expect(setsPerExercise(['Squat', 'Squat', 'Leg curl', null, 'Squat'])).toEqual([
      { name: 'Squat', sets: 3 },
      { name: 'Leg curl', sets: 1 },
    ]);
  });
});
