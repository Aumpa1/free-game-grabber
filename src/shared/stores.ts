// ข้อมูลร้านค้า — แหล่งเดียวของความจริง (เดิมต้องพิมพ์ซ้ำ 3 ไฟล์)
import type { Game } from './types';

export const STORE_IDS = ['epic', 'steam', 'gog', 'itch', 'indiegala', 'other'] as const;
export type StoreId = (typeof STORE_IDS)[number];

export const STORE_NAME: Record<StoreId, string> = {
  epic: 'Epic',
  steam: 'Steam',
  gog: 'GOG',
  itch: 'itch.io',
  indiegala: 'IndieGala',
  other: 'ร้านอื่น',
};

/** ร้านที่ส่วนเสริมกดรับให้ได้ ร้านอื่นแจ้งเตือนอย่างเดียว */
export const CLAIMABLE: ReadonlySet<StoreId> = new Set(['epic', 'steam', 'gog', 'itch', 'indiegala']);

export const canClaim = (g: Pick<Game, 'store' | 'manual'>): boolean => CLAIMABLE.has(g.store) && !g.manual;

/** ดึงรายการจาก GamerPower — ต้องได้รับสิทธิ์ก่อน (ขอพร้อมร้านเสริม) */
export const GP_ORIGINS = ['https://www.gamerpower.com/*'];

/** ร้านเสริม: ขอสิทธิ์ตอนผู้ใช้เปิดใช้ (Epic/Steam ได้ตั้งแต่ติดตั้ง) */
export const OPTIONAL_STORES = ['gog', 'itch', 'indiegala', 'other'] as const;
export type OptionalStore = (typeof OPTIONAL_STORES)[number];

export const STORE_ORIGINS: Record<OptionalStore, string[]> = {
  gog: ['https://www.gog.com/*', 'https://menu.gog.com/*', 'https://login.gog.com/*'],
  itch: ['https://*.itch.io/*'],
  indiegala: ['https://freebies.indiegala.com/*', 'https://www.indiegala.com/*'],
  other: [],
};

export const isOptionalStore = (s: string): s is OptionalStore => (OPTIONAL_STORES as readonly string[]).includes(s);

/** สิทธิ์ทั้งหมดที่ร้านนี้ต้องใช้ */
export const originsFor = (s: OptionalStore): string[] => [...STORE_ORIGINS[s], ...GP_ORIGINS];

export const LOGIN_URL: Partial<Record<StoreId, string>> = {
  epic: 'https://www.epicgames.com/id/login',
  steam: 'https://store.steampowered.com/login/',
  gog: 'https://www.gog.com/',
  itch: 'https://itch.io/login',
  indiegala: 'https://www.indiegala.com/login',
};

/** หน้า login ของแต่ละร้าน — ถ้าแท็บกดรับถูกพาไปที่นี่ แปลว่ายังไม่ได้ล็อกอิน */
export const LOGIN_REDIRECTS: readonly RegExp[] = [
  /^https:\/\/(www\.)?epicgames\.com\/id\/login/,
  /^https:\/\/store\.steampowered\.com\/login/,
  /^https:\/\/login\.gog\.com\//,
  /^https:\/\/itch\.io\/login/,
  /^https:\/\/(www\.)?indiegala\.com\/login/,
];

export const storeLabel = (g: Pick<Game, 'store' | 'shop'>): string =>
  g.store === 'other' && g.shop ? g.shop : STORE_NAME[g.store];
