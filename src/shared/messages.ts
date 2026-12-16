// รูปแบบข้อความระหว่างส่วนต่างๆ — ผิดชนิดข้อมูลจะไม่ผ่านการ build
import type { ClaimStatus, Settings } from './types';
import type { OptionalStore } from './stores';

/** คำสั่งจากหน้าแดชบอร์ด / popup → background (ผลลัพธ์ตามชนิดใน Replies) */
export type Command =
  | { type: 'check-now' }
  | { type: 'check-logins' }
  | { type: 'claim'; id: string }
  | { type: 'claim-all' }
  | { type: 'show-claim-tab'; id: string }
  | { type: 'mark-done'; id: string }
  | { type: 'reset-status'; id: string }
  | { type: 'save-settings'; settings: Partial<Settings> }
  | { type: 'disable-store'; store: OptionalStore }
  | { type: 'clear-log' }
  | { type: 'open-app' };

/** ข้อความจาก content script ในแท็บกดรับ → background */
export type PageMessage =
  | { type: 'fgg-is-claim-tab' }
  | { type: 'fgg-result'; status: ClaimStatus; detail?: string }
  | { type: 'fgg-login'; state: 'in' | 'out' }
  | { type: 'fgg-progress'; detail: string };

export type Message = Command | PageMessage;

export const send = (cmd: Command): Promise<unknown> => browser.runtime.sendMessage(cmd).catch(() => undefined);

const COMMAND_TYPES = new Set<string>([
  'check-now', 'check-logins', 'claim', 'claim-all', 'show-claim-tab', 'mark-done',
  'reset-status', 'save-settings', 'disable-store', 'clear-log', 'open-app',
]);
const PAGE_TYPES = new Set<string>(['fgg-is-claim-tab', 'fgg-result', 'fgg-login', 'fgg-progress']);

/** ตรวจรูปร่างข้อความที่รับเข้ามาก่อนใช้ — ข้อความแปลกปลอมถูกทิ้ง */
export function parseMessage(raw: unknown): Message | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const t = m.type;
  if (typeof t !== 'string' || !(COMMAND_TYPES.has(t) || PAGE_TYPES.has(t))) return null;
  const needsId = t === 'claim' || t === 'show-claim-tab' || t === 'mark-done' || t === 'reset-status';
  if (needsId && typeof m.id !== 'string') return null;
  if (t === 'save-settings' && (!m.settings || typeof m.settings !== 'object')) return null;
  if (t === 'disable-store' && typeof m.store !== 'string') return null;
  if (t === 'fgg-result' && typeof m.status !== 'string') return null;
  if (t === 'fgg-login' && m.state !== 'in' && m.state !== 'out') return null;
  if (t === 'fgg-progress' && typeof m.detail !== 'string') return null;
  return raw as Message;
}

/** Command ที่มาจากหน้าเว็บของส่วนเสริมเองเท่านั้น (ไม่ใช่จากแท็บร้านค้า) */
export const isCommand = (m: Message): m is Command => COMMAND_TYPES.has(m.type);
