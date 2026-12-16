// ตรรกะการแสดงสถานะ/ปุ่มของเกมหนึ่งเกม — ใช้ร่วมกันทั้งแดชบอร์ดและ popup
import { STATUS_TEXT, isDone, safeUrl } from '../shared/format';
import { send } from '../shared/messages';
import { STORE_NAME, canClaim } from '../shared/stores';
import type { Game, StatusEntry } from '../shared/types';
import { h } from './dom';
import type { View } from './store';

export interface GameState {
  st: Partial<StatusEntry>;
  done: boolean;
  waiting: boolean;
  claiming: boolean;
  review: { pct: number | null; min: number; pass: boolean; count: number } | null;
  text: string;
}

export function gameState(g: Game, v: Readonly<View>): GameState {
  const st: Partial<StatusEntry> = v.statuses[g.id] ?? {};
  const done = isDone(st.status);
  const waiting = !done && v.runtime.waiting.includes(g.id);
  const min = v.settings.steamMinReview;
  const review =
    g.store === 'steam'
      ? (() => {
          const pct = typeof g.reviewPct === 'number' ? g.reviewPct : null;
          return { pct, min, pass: !min || (pct != null && pct >= min), count: g.reviewCount ?? 0 };
        })()
      : null;
  const login = v.logins[g.store];
  const loginOut = login?.state === 'out' && login.how !== 'check';
  const dlc = g.kind === 'dlc' && !done ? `DLC${g.baseGame ? ' ของ ' + g.baseGame : ''} — ต้องมีเกมหลัก · เปิดหน้าร้านแล้วกดรับเอง` : '';
  const text =
    dlc ||
    st.detail ||
    (st.status ? STATUS_TEXT[st.status] : '') ||
    (!canClaim(g)
      ? 'กดเปิดหน้าร้านแล้วรับเอง'
      : review && !review.pass
        ? `ไม่รับอัตโนมัติ: รีวิว ${review.pct == null ? 'ยังไม่มี' : review.pct + '%'} ต่ำกว่า ${review.min}%`
        : loginOut
          ? `ล็อกอิน ${STORE_NAME[g.store]} ก่อน แล้วจะรับให้`
          : 'พร้อมรับ');
  return { st, done, waiting, claiming: st.status === 'claiming', review, text };
}

/** ลายเซ็นของทุกอย่างที่มีผลต่อการแสดงผลการ์ด — ไม่เปลี่ยน = ไม่ต้องวาดใหม่ */
export const gameSig = (g: Game, s: GameState): string =>
  JSON.stringify([g.title, g.cover, g.image, g.worth, g.endDate, g.kind, s.st.status, s.text, s.waiting, s.review?.pass]);

export const openUrl = (url: string) => {
  const u = safeUrl(url);
  if (u) void browser.tabs.create({ url: u });
};

export function actionButtons(g: Game, s: GameState, size: 'big' | 'card' | 'small'): HTMLElement[] {
  const out: HTMLElement[] = [];
  const cls = (base: string) => (size === 'small' ? `small ${base}` : base);
  if (s.waiting) {
    // หน้าเกมรออยู่ในหน้าต่างเบื้องหลัง (captcha / ล็อกอิน) — เปิดขึ้นมาเฉพาะตอนผู้ใช้กด
    out.push(h('button', {
      type: 'button', class: cls('cta warn'), text: size === 'big' ? 'เปิดให้ฉันยืนยัน' : 'ยืนยันเอง',
      title: 'เปิดหน้าที่รออยู่ (เช่น captcha) แก้เสร็จแล้วระบบรับต่อเองและปิดหน้าต่างให้',
      on: { click: () => void send({ type: 'show-claim-tab', id: g.id }) },
    }));
  } else if (!s.done && canClaim(g)) {
    out.push(h('button', {
      type: 'button', class: cls('cta'), disabled: s.claiming,
      text: s.claiming ? 'กำลังรับ…' : size === 'big' ? 'รับเลยตอนนี้' : 'รับ',
      on: { click: () => void send({ type: 'claim', id: g.id }) },
    }));
  }
  if (!s.done && !canClaim(g)) {
    out.push(h('button', {
      type: 'button', class: cls('ghost'), text: 'รับแล้ว', title: 'ทำเครื่องหมายว่ารับเกมนี้แล้ว',
      on: { click: () => void send({ type: 'mark-done', id: g.id }) },
    }));
  }
  out.push(h('button', {
    type: 'button', class: cls('ghost'), text: size === 'small' ? 'เปิด' : 'เปิดหน้าร้าน',
    on: { click: () => openUrl(g.url) },
  }));
  if (s.st.status && !s.claiming && size !== 'big') {
    out.push(h('button', {
      type: 'button', class: cls('ghost icon'), text: '↺', title: 'ล้างสถานะ ให้ลองรับใหม่',
      on: { click: () => void send({ type: 'reset-status', id: g.id }) },
    }));
  }
  return out;
}

/** เรียงเกม: ยังไม่ได้รับก่อน → ใกล้หมดเขตก่อน */
export function sortGames(games: readonly Game[], v: Readonly<View>): Game[] {
  const end = (g: Game) => (g.endDate ? Date.parse(g.endDate) : Infinity);
  return [...games].sort((a, b) => {
    const da = +isDone(v.statuses[a.id]?.status), db = +isDone(v.statuses[b.id]?.status);
    return da - db || end(a) - end(b);
  });
}
