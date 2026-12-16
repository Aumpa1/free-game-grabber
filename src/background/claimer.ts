/*
 * คิวกดรับเกม
 * - เปิดหน้าเกมในหน้าต่างแยกที่ย่อไว้ทีละเกม — ไม่มีแท็บโผล่ในหน้าต่างที่ผู้ใช้ใช้อยู่
 * - content script ในหน้านั้นเป็นคนกดปุ่ม แล้วรายงานผลกลับมา
 * - เจอ captcha / ต้องล็อกอิน: ค้างหน้าต่างไว้แบบย่อ ผู้ใช้กด "ยืนยันเอง" ในแดชบอร์ดเมื่อพร้อม
 */
import { isDone } from '../shared/format';
import { LOGIN_REDIRECTS, canClaim } from '../shared/stores';
import type { ClaimStatus, Game } from '../shared/types';
import { addLog, setRuntime } from './db';
import { setLogin } from './logins';
import { notify } from './notify';
import { setStatus } from './status';

const CLAIM_TIMEOUT_MS = 3 * 60 * 1000;

interface ClaimTab {
  game: Game;
  windowId: number;
  /** ยังรอผลอยู่ (null = จบรอบแล้ว แต่หน้าต่างยังค้างรอผู้ใช้) */
  pending: { resolve: () => void; timer: ReturnType<typeof setTimeout> } | null;
}

const queue: Game[] = [];
const tabs = new Map<number, ClaimTab>();
let running = false;

const LABEL: Record<ClaimStatus, string> = {
  claimed: 'รับสำเร็จ',
  owned: 'มีในคลังอยู่แล้ว',
  'needs-user': 'ต้องให้คุณช่วย',
  failed: 'ไม่สำเร็จ',
  timeout: 'หมดเวลา',
  cancelled: 'ยกเลิก (ปิดหน้าต่าง)',
  claiming: 'กำลังรับ',
};

function publish(): void {
  const waiting = [...tabs.values()].filter((t) => !t.pending).map((t) => t.game.id);
  setRuntime({ running, queued: queue.length, waiting });
}

export const isClaimTab = (tabId: number): boolean => tabs.has(tabId);
export const claimTabStore = (tabId: number) => tabs.get(tabId)?.game.store;
export const isPendingTab = (tabId: number): boolean => !!tabs.get(tabId)?.pending;
export const pendingGame = (tabId: number): Game | undefined => {
  const t = tabs.get(tabId);
  return t?.pending ? t.game : undefined;
};

export function enqueue(games: readonly Game[]): void {
  const busy = new Set([...queue.map((g) => g.id), ...[...tabs.values()].filter((t) => t.pending).map((t) => t.game.id)]);
  for (const g of games) {
    if (!canClaim(g) || busy.has(g.id)) continue;
    queue.push(g);
    busy.add(g.id);
  }
  publish();
  if (!running) void run();
}

async function run(): Promise<void> {
  running = true;
  publish();
  try {
    for (let g = queue.shift(); g; g = queue.shift()) {
      publish();
      await claimOne(g);
    }
  } finally {
    running = false;
    publish();
  }
}

function closeWindow(tabId: number): void {
  const t = tabs.get(tabId);
  tabs.delete(tabId);
  if (t) browser.windows.remove(t.windowId).catch(() => {});
  publish();
}

function claimOne(game: Game): Promise<void> {
  // หน้าต่างเก่าของเกมนี้ที่ค้างรอผู้ใช้ — ปิดแล้วเริ่มใหม่
  for (const [id, t] of tabs) if (t.game.id === game.id && !t.pending) closeWindow(id);
  setStatus(game.id, 'claiming', 'กำลังเปิดหน้าเกมเบื้องหลัง');
  addLog('เริ่มรับ: ' + game.title);

  return new Promise<void>((resolve) => {
    browser.windows
      .create({ url: game.url, state: 'minimized' })
      .then((win) => {
        const tabId = win.tabs?.[0]?.id;
        if (tabId == null || win.id == null) throw new Error('no tab');
        const timer = setTimeout(
          () => finish(tabId, 'timeout', 'หมดเวลา — กด “เปิดหน้าร้าน” เพื่อลองเอง'),
          CLAIM_TIMEOUT_MS,
        );
        tabs.set(tabId, { game, windowId: win.id, pending: { resolve, timer } });
        publish();
      })
      .catch(() => {
        setStatus(game.id, 'failed', 'เปิดหน้าเกมเบื้องหลังไม่ได้');
        resolve();
      });
  });
}

export function finish(tabId: number, status: ClaimStatus, detail = ''): void {
  const t = tabs.get(tabId);
  if (!t) return;
  const { game, pending } = t;

  // ผลที่มาหลังจบรอบ (ผู้ใช้แก้ captcha เสร็จ) — สนใจเฉพาะตอนสำเร็จ
  if (!pending) {
    if (!isDone(status)) return;
    setStatus(game.id, status, detail);
    addLog(`รับสำเร็จ (หลังคุณช่วย): ${game.title}`);
    setLogin(game.store, 'in', 'claim');
    closeWindow(tabId);
    if (status === 'claimed') notify('รับเกมฟรีแล้ว', game.title);
    return;
  }

  clearTimeout(pending.timer);
  t.pending = null;
  setStatus(game.id, status, detail);
  addLog(`${LABEL[status]}: ${game.title}${detail ? ' — ' + detail : ''}`);

  // เรียนรู้สถานะล็อกอินจากผลจริง
  if (isDone(status)) setLogin(game.store, 'in', 'claim');
  else if (status === 'needs-user' && /ล็อกอิน|login/i.test(detail)) setLogin(game.store, 'out', 'claim');

  if (status === 'needs-user') {
    notify(`${LABEL[status]}: ${game.title}`, `${detail} · กด “ยืนยันเอง” ในแดชบอร์ด`);
    publish();
  } else {
    closeWindow(tabId);
    if (status === 'claimed') notify('รับเกมฟรีแล้ว', game.title);
    else if (status !== 'cancelled' && status !== 'owned') {
      notify(`${LABEL[status]}: ${game.title}`, detail || 'ลองกด “เปิดหน้าร้าน” ในแดชบอร์ด');
    }
  }
  pending.resolve();
}

/** เปิดหน้าที่รอผู้ใช้ช่วยขึ้นมา — เรียกเมื่อผู้ใช้กดเท่านั้น */
export async function showClaimTab(gameId: string): Promise<boolean> {
  for (const [tabId, t] of tabs) {
    if (t.game.id !== gameId) continue;
    await browser.windows.update(t.windowId, { state: 'normal', focused: true }).catch(() => {});
    await browser.tabs.update(tabId, { active: true }).catch(() => {});
    return true;
  }
  return false;
}

browser.tabs.onRemoved.addListener((tabId) => {
  const t = tabs.get(tabId);
  if (!t) return;
  if (t.pending) finish(tabId, 'cancelled');
  tabs.delete(tabId);
  publish();
});

// ถูกพาไปหน้า login = ยังไม่ได้ล็อกอิน
browser.tabs.onUpdated.addListener(
  (tabId, info) => {
    if (!info.url || !tabs.get(tabId)?.pending) return;
    if (LOGIN_REDIRECTS.some((r) => r.test(info.url!))) {
      finish(tabId, 'needs-user', 'ยังไม่ได้ล็อกอิน — ล็อกอินในหน้าต่างนี้ได้เลย แล้วกดรับใหม่');
    }
  },
  { properties: ['url'] },
);
