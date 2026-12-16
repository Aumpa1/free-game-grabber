import { isDone } from '../shared/format';
import type { ClaimStatus } from '../shared/types';
import { addHistory, db, update } from './db';

export function setStatus(id: string, status: ClaimStatus, detail = ''): void {
  update('statuses', (s) => { s[id] = { status, detail, at: Date.now() }; });
  if (status === 'claimed' || status === 'owned') addHistory(id, status);
  updateBadge();
}

export function clearStatus(id: string): void {
  update('statuses', (s) => { delete s[id]; });
  updateBadge();
}

export const statusOf = (id: string) => db().statuses[id];

let lastBadge = '';
/** ตัวเลขบนไอคอน = เกมที่ยังไม่ได้รับ (อัปเดตเฉพาะตอนค่าเปลี่ยน) */
export function updateBadge(): void {
  const { games, statuses } = db();
  const left = games.filter((g) => !isDone(statuses[g.id]?.status)).length;
  const text = left ? String(left) : '';
  if (text === lastBadge) return;
  lastBadge = text;
  browser.browserAction.setBadgeText({ text });
  browser.browserAction.setBadgeBackgroundColor({ color: '#2b7a4b' });
}
