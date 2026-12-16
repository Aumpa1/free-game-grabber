import type { ClaimStatus, HistoryItem } from './types';

export const DONE: ReadonlySet<string> = new Set<ClaimStatus>(['claimed', 'owned']);
export const isDone = (status: string | undefined): boolean => !!status && DONE.has(status);

export const STATUS_TEXT: Record<ClaimStatus, string> = {
  claimed: 'รับแล้ว',
  owned: 'มีในคลังอยู่แล้ว',
  claiming: 'กำลังรับ…',
  'needs-user': 'ต้องให้คุณช่วย',
  failed: 'ไม่สำเร็จ',
  timeout: 'หมดเวลา',
  cancelled: 'ยกเลิก',
};

/** อนุญาตเฉพาะ https และไม่มีอักขระที่ทำให้หลุดออกจาก url("…") ได้ */
export const safeUrl = (u: string | undefined | null): string =>
  /^https:\/\/[^\s"'()<>\\]+$/.test(u ?? '') ? (u as string) : '';

const dateFmt = new Intl.DateTimeFormat('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
const shortFmt = new Intl.DateTimeFormat('th-TH', { dateStyle: 'short', timeStyle: 'short' });
export const fmtDate = (ts: number): string => dateFmt.format(ts);
export const fmtShort = (ts: number): string => shortFmt.format(ts);

/** เวลาที่เหลือก่อนหมดเขต (ms) หรือ null ถ้าไม่มีวันหมดเขต */
export function msLeft(endIso: string | null | undefined, now = Date.now()): number | null {
  const end = Date.parse(endIso ?? '');
  return Number.isFinite(end) ? Math.max(0, end - now) : null;
}

const pad = (n: number) => String(n).padStart(2, '0');

export function shortLeft(ms: number): string {
  if (ms <= 0) return 'หมดเขตแล้ว';
  const d = Math.floor(ms / 864e5);
  const h = Math.floor((ms % 864e5) / 36e5);
  const m = Math.floor((ms % 36e5) / 6e4);
  const s = Math.floor((ms % 6e4) / 1e3);
  if (d > 0) return `${d} วัน ${h} ชม.`;
  if (h > 0) return `${h}:${pad(m)}:${pad(s)}`;
  return `${m}:${pad(s)}`;
}

export function clockParts(ms: number): { d: string; h: string; m: string; s: string } {
  return {
    d: String(Math.floor(ms / 864e5)),
    h: pad(Math.floor((ms % 864e5) / 36e5)),
    m: pad(Math.floor((ms % 36e5) / 6e4)),
    s: pad(Math.floor((ms % 6e4) / 1e3)),
  };
}

/** "$4.99" / "THB 590.00" / "฿199.00" / "19,99 €" → { cur, n } */
export function parseWorth(str: string | undefined): { cur: string; n: number } | null {
  const m = String(str ?? '').match(/^\s*([^\d\s.,-]*)\s*([\d.,]+)\s*([^\d\s.,]*)\s*$/);
  if (!m) return null;
  let cur = (m[1] || m[3] || '$').toUpperCase();
  if (cur === 'THB') cur = '฿';
  if (cur === 'USD' || cur === 'US$') cur = '$';
  const raw = m[2]!;
  const n = parseFloat(/,\d{2}$/.test(raw) && !raw.includes('.') ? raw.replace(',', '.') : raw.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? { cur, n } : null;
}

/** มูลค่ารวมของเกมที่ได้มา แยกตามสกุลเงิน */
export function savingsText(history: readonly HistoryItem[]): string {
  const totals = new Map<string, number>();
  for (const h of history) {
    if (h.status !== 'claimed') continue;
    const w = parseWorth(h.worth);
    if (w) totals.set(w.cur, (totals.get(w.cur) ?? 0) + w.n);
  }
  const parts = [...totals]
    .sort((a, b) => b[1] - a[1])
    .map(([c, v]) => c + v.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: v % 1 ? 2 : 0 }));
  return parts.length ? parts.join(' + ') : '—';
}
