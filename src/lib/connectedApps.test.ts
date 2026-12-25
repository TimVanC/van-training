import { describe, expect, it } from 'vitest';
import {
  appReturnUrl,
  connectingAppName,
  isCodeChallenge,
  isConnectableApp,
  linkedSplit,
  nextPath,
  pathAfterSplit,
  withNext,
} from './connectedApps';

describe('nextPath', () => {
  it('returns to the connect page with everything the app sent', () => {
    const path = '/connect/kenso?state=abc.def&code_challenge=xyz';
    expect(nextPath(`?next=${encodeURIComponent(path)}`)).toBe(path);
  });

  it('goes home for anything else', () => {
    for (const next of ['', '/settings', 'https://evil.example', '//evil.example', '/connect/../admin', '/connect/kenso/\\evil', 'javascript:alert(1)']) {
      expect(nextPath(`?next=${encodeURIComponent(next)}`)).toBe('/');
    }
    expect(nextPath('')).toBe('/');
  });
});

describe('making a split while linking', () => {
  const next = '/connect/kenso?state=a.b&code_challenge=xyz';
  const search = `?next=${encodeURIComponent(next)}`;

  it('remembers the way back on every page', () => {
    expect(nextPath(withNext('/onboarding?mode=scan', search).split('?')[1])).toBe(next);
    expect(withNext('/splits/new/manual', '')).toBe('/splits/new/manual');
    expect(connectingAppName(search)).toBe('KENSO');
    expect(connectingAppName('')).toBeNull();
  });

  it('comes back with the new split picked, once', () => {
    const back = pathAfterSplit(search, 's1', '/lift');
    expect(back).toBe(`${next}&split=s1`);
    expect(pathAfterSplit(`?next=${encodeURIComponent(back)}`, 's2', '/lift')).toBe(`${next}&split=s2`);
    expect(pathAfterSplit('', 's1', '/lift')).toBe('/lift');
  });
});

describe('linkedSplit', () => {
  const splits = [
    { id: 'a', name: 'PPL', isPreferred: true },
    { id: 'b', name: 'Upper Lower' },
  ];
  const linkedAt = '2026-12-20T10:00:00Z';

  it('is the one picked, whatever was trained or starred before', () => {
    expect(linkedSplit(splits, 'b', linkedAt, [{ splitName: 'PPL', savedAt: '2026-12-19T10:00:00Z' }])?.id).toBe('b');
  });

  it('follows a later switch', () => {
    expect(linkedSplit(splits, 'b', linkedAt, [{ splitName: 'PPL', savedAt: '2026-12-22T10:00:00Z' }])?.id).toBe('a');
  });

  it('falls back when the picked one was deleted', () => {
    expect(linkedSplit(splits, null, linkedAt, [])?.id).toBe('a');
    expect(linkedSplit([], null, linkedAt, [])).toBeNull();
  });
});

describe('connect requests', () => {
  it('knows the apps and nothing else', () => {
    expect(isConnectableApp('kenso')).toBe(true);
    expect(isConnectableApp('toString')).toBe(false);
    expect(isConnectableApp(undefined)).toBe(false);
  });

  it('takes a SHA-256 challenge only', () => {
    expect(isCodeChallenge('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM')).toBe(true);
    expect(isCodeChallenge('short')).toBe(false);
    expect(isCodeChallenge(null)).toBe(false);
  });

  it('sends the answer back with the state it came with', () => {
    expect(appReturnUrl('kenso', 'a+b', { code: 'c' })).toBe('nutricast://integrations/van-training?code=c&state=a%2Bb');
    expect(appReturnUrl('kenso', 's', { error: 'cancelled' })).toBe('nutricast://integrations/van-training?error=cancelled&state=s');
  });
});
