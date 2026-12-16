/*
 * ที่เก็บข้อมูลของ background
 * - โหลดจาก storage.local ครั้งเดียวตอนเริ่ม แล้วถือไว้ในหน่วยความจำ (ไม่ต้องอ่านดิสก์ซ้ำทุกครั้ง)
 * - การแก้ไขทั้งหมดทำบนข้อมูลชุดเดียว จึงไม่มีปัญหาเขียนทับกันเหมือนแบบ อ่าน-แก้-เขียน
 * - รวบการเขียนที่เกิดติดๆ กันเป็นครั้งเดียว (ลดงานดิสก์ และหน้าแดชบอร์ดวาดใหม่น้อยลง)
 */
import { HISTORY_MAX, LOG_MAX, PERSISTED_KEYS, emptyRuntime, migrate, type PersistedKey } from '../shared/state';
import type { PersistedState, RuntimeState } from '../shared/types';

const FLUSH_MS = 120;

let state!: PersistedState;
const runtime: RuntimeState = emptyRuntime();
const dirty = new Set<PersistedKey>();
let runtimeDirty = false;
let timer: ReturnType<typeof setTimeout> | null = null;

export const ready: Promise<void> = (async () => {
  const raw = await browser.storage.local.get([...PERSISTED_KEYS]);
  const res = migrate(raw, true);
  state = res.state;
  if (res.changed) await browser.storage.local.set({ ...state });
  await browser.storage.session.set({ runtime });
})();

/** อ่านอย่างเดียว — แก้ไขผ่าน update() เท่านั้น */
export const db = (): Readonly<PersistedState> => state;
export const rt = (): Readonly<RuntimeState> => runtime;

export function update<K extends PersistedKey>(key: K, fn: (v: PersistedState[K]) => PersistedState[K] | void): void {
  const next = fn(state[key]);
  if (next !== undefined) state[key] = next;
  dirty.add(key);
  schedule();
}

export function setRuntime(patch: Partial<RuntimeState>): void {
  Object.assign(runtime, patch);
  runtimeDirty = true;
  schedule();
}

function schedule(): void {
  if (!timer) timer = setTimeout(flush, FLUSH_MS);
}

export async function flush(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  const keys = [...dirty];
  dirty.clear();
  const jobs: Promise<void>[] = [];
  if (keys.length) jobs.push(browser.storage.local.set(Object.fromEntries(keys.map((k) => [k, state[k]]))));
  if (runtimeDirty) {
    runtimeDirty = false;
    jobs.push(browser.storage.session.set({ runtime: { ...runtime } }));
  }
  await Promise.all(jobs);
}

export function addLog(text: string): void {
  update('log', (log) => [{ at: Date.now(), text }, ...log].slice(0, LOG_MAX));
}

export function addHistory(id: string, status: 'claimed' | 'owned'): void {
  if (state.history.some((h) => h.id === id)) return;
  const g = state.games.find((x) => x.id === id);
  if (!g) return;
  update('history', (h) => [
    {
      id, status, at: Date.now(),
      title: g.title, store: g.store, shop: g.shop ?? '', url: g.url,
      image: g.cover || g.image || '', worth: g.worth ?? '',
    },
    ...h,
  ].slice(0, HISTORY_MAX));
}
