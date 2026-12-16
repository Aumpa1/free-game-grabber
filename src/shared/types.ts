// ชนิดข้อมูลกลางของทั้งส่วนเสริม — background, หน้าเว็บ และ content script ใช้ชุดเดียวกัน
import type { StoreId } from './stores';

export interface Game {
  /** key กันซ้ำ เช่น "epic:p/slug", "steam:123", "gp:456" */
  id: string;
  store: StoreId;
  title: string;
  url: string;
  image?: string;
  cover?: string;
  worth?: string;
  /** ISO time; null = ไม่มีวันหมดเขต */
  endDate?: string | null;
  instructions?: string;
  /** ชื่อร้านจริงของรายการ "other" */
  shop?: string;
  source?: 'epic' | 'steam' | 'gamerpower';
  reviewPct?: number | null;
  reviewCount?: number;
  kind?: 'game' | 'dlc';
  baseGame?: string;
  /** ต้องให้ผู้ใช้รับเองที่หน้าร้าน (เช่น DLC ที่ต้องผ่านตะกร้า) */
  manual?: boolean;
}

export type ClaimStatus = 'claiming' | 'claimed' | 'owned' | 'needs-user' | 'failed' | 'timeout' | 'cancelled';

export interface StatusEntry {
  status: ClaimStatus;
  detail: string;
  at: number;
}

export type LoginState = 'in' | 'out' | 'unknown';
/** check = เช็กเบื้องหลัง (อาจผิด), page = หน้าร้านบอกเอง, claim = รู้จากผลการกดรับ */
export type LoginSource = 'check' | 'page' | 'claim';

export interface LoginInfo {
  state: LoginState;
  at: number;
  how: LoginSource;
}

export interface HistoryItem {
  id: string;
  status: 'claimed' | 'owned';
  at: number;
  title: string;
  store: StoreId;
  shop: string;
  url: string;
  image: string;
  worth: string;
}

export interface LogItem {
  at: number;
  text: string;
}

export interface Settings {
  autoCheck: boolean;
  autoClaim: boolean;
  intervalHours: number;
  notify: boolean;
  /** มือถือ / VR / คอนโซล */
  includeNonPC: boolean;
  /** DLC / ไอเทมเสริม (ต้องมีเกมหลักก่อน) */
  includeDLC: boolean;
  /** 0 = ไม่กรอง */
  steamMinReview: number;
  stores: Record<StoreId, boolean>;
}

/** ข้อมูลถาวรใน storage.local */
export interface PersistedState {
  schema: number;
  settings: Settings;
  games: Game[];
  statuses: Record<string, StatusEntry>;
  history: HistoryItem[];
  log: LogItem[];
  logins: Partial<Record<StoreId, LoginInfo>>;
  lastCheck: number;
  hiddenDLC: number;
  /** GamerPower id → URL ปลายทางจริง */
  gpResolved: Record<string, string>;
}

/** สถานะชั่วคราวขณะทำงาน (storage.session — หายเมื่อปิดเบราว์เซอร์) */
export interface RuntimeState {
  checking: boolean;
  running: boolean;
  queued: number;
  /** เกมที่หน้าต่างเบื้องหลังรอผู้ใช้ช่วย (captcha / ล็อกอิน) */
  waiting: string[];
  /** ร้านที่เปิดใช้จริง (ติ๊กไว้ + ได้สิทธิ์แล้ว) */
  active: Record<StoreId, boolean>;
}
