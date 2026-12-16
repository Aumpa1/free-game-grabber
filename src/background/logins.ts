/*
 * สถานะล็อกอิน — เช็กแบบเดียวกับที่เว็บร้านเช็กเอง: ไม่อ่านรหัสผ่าน ไม่อ่านโทเค็น ดูแค่ว่า "ล็อกอินอยู่ไหม"
 */
import type { StoreId } from '../shared/stores';
import type { LoginInfo, LoginSource, LoginState } from '../shared/types';
import { db, update } from './db';

type Check = () => Promise<LoginState>;
const get = (url: string) => fetch(url, { credentials: 'include', cache: 'no-store' });

const CHECKS: Partial<Record<StoreId, Check>> = {
  async epic() {
    // หน้าร้านใส่ <egs-navigation isloggedin="true|false"> ไว้ใน HTML — อ่านเป็นข้อความเฉยๆ ไม่รันอะไร
    const s = await get('https://store.epicgames.com/en-US/');
    if (s.ok) {
      const m = (await s.text()).match(/<egs-navigation[^>]*\bisloggedin="(true|false)"/i);
      if (m) return m[1]!.toLowerCase() === 'true' ? 'in' : 'out';
    }
    const r = await get('https://www.epicgames.com/account/personal');
    if (/\/id\/login/.test(r.url)) return 'out';
    return r.ok && /\/account\//.test(r.url) ? 'in' : 'unknown';
  },
  async steam() {
    const r = await get('https://store.steampowered.com/account/');
    r.body?.cancel().catch(() => {});
    if (/\/login/.test(r.url)) return 'out';
    return r.ok && /\/account/.test(r.url) ? 'in' : 'unknown';
  },
  async gog() {
    const j = (await (await get('https://menu.gog.com/v1/account/basic')).json()) as { isLoggedIn?: boolean };
    return j?.isLoggedIn === true ? 'in' : j?.isLoggedIn === false ? 'out' : 'unknown';
  },
  async itch() {
    const r = await get('https://itch.io/my-feed');
    r.body?.cancel().catch(() => {});
    if (r.url.includes('/login')) return 'out';
    return r.ok ? 'in' : 'unknown';
  },
  async indiegala() {
    const r = await get('https://www.indiegala.com/library');
    r.body?.cancel().catch(() => {});
    if (/\/login/.test(r.url)) return 'out';
    return r.ok ? 'in' : 'unknown';
  },
};

/** ผลที่เห็นจากหน้าเว็บจริงเชื่อได้นานแค่ไหน ก่อนยอมให้การเช็กเบื้องหลังมาแทน */
export const OBSERVED_TRUST_MS = 24 * 60 * 60 * 1000;

/**
 * ตัดสินว่าจะเก็บสถานะใหม่หรือไม่
 * - "unknown" ไม่ทับผลที่รู้แน่
 * - ผลจากหน้าเว็บจริง/การกดรับ ชนะการเช็กเบื้องหลัง (การกันติดตามของเบราว์เซอร์อาจบังคุกกี้ไว้)
 */
export function nextLogin(prev: LoginInfo | undefined, state: LoginState, how: LoginSource, now: number): LoginInfo | null {
  if (state === 'unknown' && prev && prev.state !== 'unknown') return null;
  if (how === 'check' && prev && prev.how !== 'check' && now - prev.at < OBSERVED_TRUST_MS) return null;
  return { state, how, at: now };
}

export function setLogin(store: StoreId, state: LoginState, how: LoginSource): void {
  const next = nextLogin(db().logins[store], state, how, Date.now());
  if (!next) return;
  const prev = db().logins[store];
  if (prev && prev.state === next.state && prev.how === next.how && next.at - prev.at < 60_000) return;
  update('logins', (l) => { l[store] = next; });
}

/** สถานะ "ยังไม่ได้ล็อกอิน" ที่ยืนยันจากหน้าเว็บจริง — ใช้ข้ามการรับอัตโนมัติ */
export const confirmedOut = (store: StoreId): boolean => {
  const l = db().logins[store];
  return !!l && l.state === 'out' && l.how !== 'check';
};

let lastRun = 0;
const TIMEOUT_MS = 15_000;

export async function checkLogins(active: Readonly<Record<StoreId, boolean>>, force = false): Promise<void> {
  if (!force && Date.now() - lastRun < 2 * 60_000) return;
  lastRun = Date.now();
  await Promise.all(
    (Object.keys(CHECKS) as StoreId[])
      .filter((k) => active[k])
      .map(async (k) => {
        let state: LoginState = 'unknown';
        try {
          state = await Promise.race([
            CHECKS[k]!(),
            new Promise<LoginState>((r) => setTimeout(() => r('unknown'), TIMEOUT_MS)),
          ]);
        } catch {
          /* เช็กไม่ได้ = ไม่แน่ใจ */
        }
        setLogin(k, state, 'check');
      }),
  );
}
