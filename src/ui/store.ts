/*
 * ข้อมูลฝั่งหน้าเว็บ: อ่านจาก storage ตรงๆ แล้วฟังการเปลี่ยนแปลง
 * - ไม่ต้องถาม background ทุกครั้ง และไม่ต้องลากข้อมูลทั้งหมดมาใหม่เมื่อมีอะไรเปลี่ยนนิดเดียว
 * - ส่วนต่างๆ ของหน้าสมัครฟังเฉพาะ key ที่ตัวเองใช้ แล้ววาดใหม่ครั้งเดียวต่อเฟรม
 */
import { PERSISTED_KEYS, emptyRuntime, migrate, normalizeKey, type PersistedKey } from '../shared/state';
import type { PersistedState, RuntimeState } from '../shared/types';

export type ViewKey = PersistedKey | 'runtime';
export type View = PersistedState & { runtime: RuntimeState };

type Sub = { keys: ReadonlySet<ViewKey>; fn: () => void };

let view!: View;
const subs: Sub[] = [];
const pending = new Set<ViewKey>();
let frame = 0;

export const get = (): Readonly<View> => view;

/** fn จะถูกเรียกทันทีหนึ่งครั้ง และทุกครั้งที่ key ใน keys เปลี่ยน */
export function watch(keys: readonly ViewKey[], fn: () => void): void {
  subs.push({ keys: new Set(keys), fn });
  if (view) fn();
}

function flush(): void {
  frame = 0;
  const changed = new Set(pending);
  pending.clear();
  for (const s of subs) {
    for (const k of changed) {
      if (s.keys.has(k)) {
        s.fn();
        break;
      }
    }
  }
}

function mark(k: ViewKey): void {
  pending.add(k);
  if (!frame) frame = requestAnimationFrame(flush);
}

export async function start(): Promise<void> {
  const [local, session] = await Promise.all([
    browser.storage.local.get([...PERSISTED_KEYS]),
    browser.storage.session.get('runtime'),
  ]);
  view = { ...migrate(local).state, runtime: { ...emptyRuntime(), ...(session.runtime as RuntimeState | undefined) } };

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.runtime) {
      view.runtime = { ...emptyRuntime(), ...(changes.runtime.newValue as RuntimeState | undefined) };
      mark('runtime');
    }
    if (area !== 'local') return;
    for (const k of PERSISTED_KEYS) {
      if (!(k in changes)) continue;
      (view as unknown as Record<string, unknown>)[k] = normalizeKey(k, changes[k]!.newValue);
      mark(k);
    }
  });
  for (const s of subs) s.fn();
}
