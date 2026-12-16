// โครงสร้างข้อมูลที่เก็บในเครื่อง + การตรวจรูปแบบ + การย้ายข้อมูลจากเวอร์ชันเก่า
import { normalizeSettings } from './settings';
import { STORE_IDS } from './stores';
import type { PersistedState, RuntimeState } from './types';

export const SCHEMA = 2;
export const HISTORY_MAX = 2000;
export const LOG_MAX = 100;

export type PersistedKey = keyof PersistedState;

const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const obj = <T extends object>(v: unknown): T =>
  (v && typeof v === 'object' && !Array.isArray(v) ? { ...(v as T) } : ({} as T));
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** แปลงค่าดิบของแต่ละ key ให้เป็นรูปแบบที่ถูกต้องเสมอ (ข้อมูลเสีย/หายไม่ทำให้หน้าพัง) */
const NORMALIZE: { [K in PersistedKey]: (v: unknown) => PersistedState[K] } = {
  schema: () => SCHEMA,
  settings: normalizeSettings,
  games: (v) => arr(v),
  statuses: (v) => obj(v),
  history: (v) => arr<PersistedState['history'][number]>(v).slice(0, HISTORY_MAX),
  log: (v) => arr<PersistedState['log'][number]>(v).slice(0, LOG_MAX),
  logins: (v) => obj(v),
  lastCheck: num,
  hiddenDLC: num,
  gpResolved: (v) => obj(v),
};

export const PERSISTED_KEYS = Object.keys(NORMALIZE) as PersistedKey[];

export function normalizeKey<K extends PersistedKey>(key: K, raw: unknown): PersistedState[K] {
  return NORMALIZE[key](raw);
}

export function emptyRuntime(): RuntimeState {
  const active = Object.fromEntries(STORE_IDS.map((k) => [k, false])) as RuntimeState['active'];
  return { checking: false, running: false, queued: 0, waiting: [], active };
}

/**
 * อ่านข้อมูลดิบทั้งหมดแล้วแปลงเป็นโครงสร้างปัจจุบัน
 * - v1 (ส่วนเสริม 1.x): key ชุดเดียวกันแต่ไม่มี schema
 * - startup=true (background ตอนเปิดเบราว์เซอร์): ล้างสถานะ "กำลังรับ" ที่ค้างจากการปิดกลางคัน
 *   (เดิมทำให้ปุ่มรับของเกมนั้นกดไม่ได้ตลอดไป)
 */
export function migrate(raw: Record<string, unknown>, startup = false): { state: PersistedState; changed: boolean } {
  const state = Object.fromEntries(PERSISTED_KEYS.map((k) => [k, NORMALIZE[k](raw[k])])) as unknown as PersistedState;
  let changed = num(raw.schema) !== SCHEMA;
  if (startup) {
    for (const [id, st] of Object.entries(state.statuses)) {
      if (!st || typeof st !== 'object' || st.status === 'claiming') {
        delete state.statuses[id];
        changed = true;
      }
    }
  }
  return { state, changed };
}
