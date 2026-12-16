import { STORE_IDS } from './stores';
import type { Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  autoCheck: true,
  autoClaim: true,
  intervalHours: 6,
  notify: true,
  includeNonPC: false,
  includeDLC: false,
  steamMinReview: 0,
  stores: { epic: true, steam: true, gog: true, itch: true, indiegala: true, other: true },
};

const INTERVALS = [1, 3, 6, 12, 24];
const REVIEW_STEPS = [0, 50, 70, 80, 90];

/** รวมค่าที่บันทึกไว้กับค่าเริ่มต้น และบังคับให้อยู่ในช่วงที่ถูกต้อง (กันข้อมูลเสีย) */
export function normalizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Settings>;
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  const d = DEFAULT_SETTINGS;
  const stores = { ...d.stores };
  for (const k of STORE_IDS) stores[k] = bool(r.stores?.[k], d.stores[k]);
  const hours = Number(r.intervalHours);
  const review = Number(r.steamMinReview);
  return {
    autoCheck: bool(r.autoCheck, d.autoCheck),
    autoClaim: bool(r.autoClaim, d.autoClaim),
    notify: bool(r.notify, d.notify),
    includeNonPC: bool(r.includeNonPC, d.includeNonPC),
    includeDLC: bool(r.includeDLC, d.includeDLC),
    intervalHours: INTERVALS.includes(hours) ? hours : d.intervalHours,
    steamMinReview: REVIEW_STEPS.includes(review) ? review : d.steamMinReview,
    stores,
  };
}
