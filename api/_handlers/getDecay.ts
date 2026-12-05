import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticate } from '../_lib/auth.js';
import { loadPeakRows } from '../_lib/peakRows.js';
import { computeDecayReport } from '../../src/lib/decay.js';
import { buildLiftSeries } from '../../src/lib/peak.js';

/**
 * Muscle decay: for each muscle, when it was last trained and how much
 * strength has probably gone since, calibrated by the caller's own past
 * comebacks. Reads the same rows as Peak Strength (app log plus imported
 * history) so the calibration sees every layoff on record.
 */
export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  try {
    const auth = await authenticate(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.message });
      return;
    }
    const rows = await loadPeakRows(auth.supabase, auth.userId);
    res.status(200).json(computeDecayReport(rows, buildLiftSeries(rows), new Date()));
  } catch (error) {
    console.error('Error in getDecay:', error);
    res.status(500).json({ error: 'Internal Server Error' });
  }
}
