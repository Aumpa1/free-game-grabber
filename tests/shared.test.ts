import { describe, expect, it } from 'vitest';
import { isDone, parseWorth, safeUrl, savingsText, shortLeft } from '../src/shared/format';
import { parseMessage } from '../src/shared/messages';
import { parseSteamReview, passesReview } from '../src/shared/review';
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/settings';
import { HISTORY_MAX, SCHEMA, migrate } from '../src/shared/state';
import { canClaim } from '../src/shared/stores';
import type { HistoryItem } from '../src/shared/types';

describe('รีวิว Steam', () => {
  it('อ่านเปอร์เซ็นต์และจำนวนรีวิว', () => {
    expect(parseSteamReview('Mostly Positive<br>75% of the 1,666 user reviews for this game are positive.')).toEqual({ pct: 75, count: 1666 });
    expect(parseSteamReview(null)).toBeNull();
  });
  it('เกณฑ์ขั้นต่ำใช้กับ Steam เท่านั้น', () => {
    expect(passesReview({ store: 'steam', reviewPct: 60 }, { steamMinReview: 70 })).toBe(false);
    expect(passesReview({ store: 'steam', reviewPct: null }, { steamMinReview: 70 })).toBe(false);
    expect(passesReview({ store: 'steam', reviewPct: null }, { steamMinReview: 0 })).toBe(true);
    expect(passesReview({ store: 'epic' }, { steamMinReview: 90 })).toBe(true);
  });
});

describe('รูปแบบตัวเลข / ข้อความ', () => {
  it('อ่านราคาหลายสกุล', () => {
    expect(parseWorth('$4.99')).toEqual({ cur: '$', n: 4.99 });
    expect(parseWorth('THB 590.00')).toEqual({ cur: '฿', n: 590 });
    expect(parseWorth('19,99€')).toEqual({ cur: '€', n: 19.99 });
    expect(parseWorth('N/A')).toBeNull();
  });
  it('รวมมูลค่าเฉพาะที่รับสำเร็จ', () => {
    const h = (worth: string, status: 'claimed' | 'owned' = 'claimed') => ({ worth, status }) as HistoryItem;
    expect(savingsText([h('$5'), h('$2.50'), h('฿100'), h('$99', 'owned')])).toBe('฿100 + $7.50');
    expect(savingsText([])).toBe('—');
  });
  it('นับถอยหลัง', () => {
    expect(shortLeft(0)).toBe('หมดเขตแล้ว');
    expect(shortLeft(2 * 864e5 + 3 * 36e5)).toBe('2 วัน 3 ชม.');
    expect(shortLeft(65_000)).toBe('1:05');
  });
  it('ลิงก์ต้องเป็น https และไม่มีอักขระแปลก', () => {
    expect(safeUrl('https://store.steampowered.com/app/1/')).toBeTruthy();
    expect(safeUrl('javascript:alert(1)')).toBe('');
    expect(safeUrl('https://x.com/"onerror=1')).toBe('');
  });
  it('สถานะเสร็จ', () => {
    expect(isDone('claimed') && isDone('owned')).toBe(true);
    expect(isDone('failed') || isDone(undefined)).toBe(false);
  });
});

describe('ตั้งค่า', () => {
  it('ค่าที่เสีย/หายกลับเป็นค่าเริ่มต้น', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    const s = normalizeSettings({ intervalHours: 5, steamMinReview: 80, autoClaim: 'yes', stores: { steam: false } });
    expect(s.intervalHours).toBe(6);
    expect(s.steamMinReview).toBe(80);
    expect(s.autoClaim).toBe(true);
    expect(s.stores.steam).toBe(false);
    expect(s.stores.epic).toBe(true);
  });
});

describe('ย้ายข้อมูลจากเวอร์ชัน 1.x', () => {
  const v1 = {
    settings: { autoClaim: false, intervalHours: 12 },
    games: [{ id: 'steam:1', store: 'steam', title: 'A', url: 'https://store.steampowered.com/app/1/' }],
    statuses: { 'steam:1': { status: 'claiming', detail: '', at: 1 }, 'epic:p/x': { status: 'claimed', detail: '', at: 2 } },
    history: Array.from({ length: HISTORY_MAX + 50 }, (_, i) => ({ id: String(i) })),
    log: 'เสีย',
  };
  it('เก็บข้อมูลเดิมไว้ และเติม schema', () => {
    const { state, changed } = migrate(v1);
    expect(changed).toBe(true);
    expect(state.schema).toBe(SCHEMA);
    expect(state.settings.autoClaim).toBe(false);
    expect(state.settings.intervalHours).toBe(12);
    expect(state.games).toHaveLength(1);
    expect(state.history).toHaveLength(HISTORY_MAX);
    expect(state.log).toEqual([]);
  });
  it('ตอนเปิดเบราว์เซอร์ ล้างสถานะ "กำลังรับ" ที่ค้าง', () => {
    const { state } = migrate(v1, true);
    expect(state.statuses['steam:1']).toBeUndefined();
    expect(state.statuses['epic:p/x']?.status).toBe('claimed');
  });
  it('ข้อมูลรุ่นปัจจุบันไม่ต้องเขียนใหม่', () => {
    const { state } = migrate(v1);
    expect(migrate({ ...state }).changed).toBe(false);
  });
});

describe('ตรวจข้อความ', () => {
  it('รับเฉพาะรูปแบบที่รู้จัก', () => {
    expect(parseMessage({ type: 'claim', id: 'steam:1' })).toBeTruthy();
    expect(parseMessage({ type: 'claim' })).toBeNull();
    expect(parseMessage({ type: 'get-state' })).toBeNull();
    expect(parseMessage({ type: 'fgg-login', state: 'maybe' })).toBeNull();
    expect(parseMessage('claim')).toBeNull();
    expect(parseMessage(null)).toBeNull();
  });
});

describe('กดรับอัตโนมัติได้ไหม', () => {
  it('ร้านอื่นและ DLC แบบต้องผ่านตะกร้า ไม่กดให้', () => {
    expect(canClaim({ store: 'epic' })).toBe(true);
    expect(canClaim({ store: 'other' })).toBe(false);
    expect(canClaim({ store: 'steam', manual: true })).toBe(false);
  });
});
