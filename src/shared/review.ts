import type { Game, Settings } from './types';

/** "Mostly Positive<br>75% of the 666 user reviews…" → { pct: 75, count: 666 } */
export function parseSteamReview(tooltip: string | null | undefined): { pct: number; count: number } | null {
  const m = String(tooltip ?? '').match(/(\d+)%\s+of the\s+([\d,]+)\s+user review/i);
  return m ? { pct: Number(m[1]), count: Number(m[2]!.replace(/,/g, '')) } : null;
}

/** เกม Steam ผ่านเกณฑ์รีวิวขั้นต่ำไหม (0 = ไม่กรอง) */
export function passesReview(g: Pick<Game, 'store' | 'reviewPct'>, settings: Pick<Settings, 'steamMinReview'>): boolean {
  const min = settings.steamMinReview || 0;
  if (g.store !== 'steam' || !min) return true;
  return typeof g.reviewPct === 'number' && g.reviewPct >= min;
}
