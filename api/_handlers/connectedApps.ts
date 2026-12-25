import type { VercelRequest, VercelResponse } from '@vercel/node';
import { isCodeChallenge, isConnectableApp } from '../../src/lib/connectedApps.js';
import { authenticate } from '../_lib/auth.js';
import { CODE_LIFETIME_MS, hashSecret, newSecret } from '../_lib/connectedApps.js';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_SPLIT = '00000000-0000-0000-0000-000000000000';

/**
 * The signed-in user's side of linking another app.
 * GET: which apps are linked.
 * POST { action: 'allow', app, codeChallenge, splitId }: a one-time code for that
 *   app, with the split they run now.
 * POST { action: 'disconnect', app }: the app's key stops working at once.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const auth = await authenticate(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.message });
      return;
    }
    const { supabase, userId } = auth;

    if (req.method === 'GET') {
      const { data, error } = await supabase
        .from('connected_apps')
        .select('app, created_at, last_used_at')
        .eq('user_id', userId);
      if (error) throw error;
      res.status(200).json({ apps: data ?? [] });
      return;
    }

    const { action, app, codeChallenge, splitId } = (req.body ?? {}) as Record<string, unknown>;
    if (!isConnectableApp(app)) {
      res.status(400).json({ error: 'Unknown app.' });
      return;
    }

    if (action === 'disconnect') {
      // The code too, so one that is still on its way can't link it again.
      const codes = await supabase.from('connected_app_codes').delete().eq('user_id', userId).eq('app', app);
      if (codes.error) throw codes.error;
      const { error } = await supabase.from('connected_apps').delete().eq('user_id', userId).eq('app', app);
      if (error) throw error;
      res.status(200).json({ disconnected: true });
      return;
    }

    if (action !== 'allow' || !isCodeChallenge(codeChallenge)) {
      res.status(400).json({ error: 'This link is incomplete. Go back to the app and try again.' });
      return;
    }

    const split = await supabase
      .from('splits')
      .select('id')
      .eq('user_id', userId)
      .eq('id', typeof splitId === 'string' && UUID.test(splitId) ? splitId : NO_SPLIT)
      .maybeSingle();
    if (split.error) throw split.error;
    if (!split.data) {
      res.status(400).json({ error: 'Pick the split you are running now.' });
      return;
    }

    // One open code per user and app: tapping Allow again replaces the last one.
    const old = await supabase.from('connected_app_codes').delete().eq('user_id', userId).eq('app', app);
    if (old.error) throw old.error;
    const code = newSecret();
    const { error } = await supabase.from('connected_app_codes').insert({
      code_hash: hashSecret(code),
      user_id: userId,
      app,
      code_challenge: codeChallenge,
      split_id: split.data.id,
      expires_at: new Date(Date.now() + CODE_LIFETIME_MS).toISOString(),
    });
    if (error) throw error;
    res.status(200).json({ code });
  } catch (error) {
    console.error('Error in connectedApps:', error);
    res.status(500).json({ error: "That didn't work. Try again." });
  }
}
