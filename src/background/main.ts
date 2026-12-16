/*
 * Free Game Grabber — background
 *
 *  1. ดึงรายการเกมแจกฟรีจาก API สาธารณะ (ไม่ส่งคุกกี้ไป)
 *  2. เปิดหน้าเกมในหน้าต่างเบื้องหลัง ให้ content script กดรับด้วยบัญชีที่คุณล็อกอินไว้ในเบราว์เซอร์
 *  3. เก็บทุกอย่างไว้ใน storage ของเบราว์เซอร์เท่านั้น — ไม่มีการส่งข้อมูลไปเซิร์ฟเวอร์อื่น
 *
 * หน้าเว็บของส่วนเสริมอ่านข้อมูลจาก storage โดยตรง (ฟังการเปลี่ยนแปลง) — ไฟล์นี้รับแค่ "คำสั่ง"
 */
import { isCommand, parseMessage, type Command, type PageMessage } from '../shared/messages';
import { normalizeSettings } from '../shared/settings';
import { GP_ORIGINS, OPTIONAL_STORES, STORE_ORIGINS, isOptionalStore } from '../shared/stores';
import { openApp } from './app-window';
import { claimTabStore, enqueue, finish, isClaimTab, pendingGame, showClaimTab } from './claimer';
import { checkGames, claimAllCandidates, refreshActive } from './checker';
import { db, flush, ready, update } from './db';
import { checkLogins, setLogin } from './logins';
import { grantedOptionalStores, syncContentScripts } from './permissions';
import { clearStatus, setStatus, updateBadge } from './status';

const ALARM = 'check';

async function scheduleAlarm(): Promise<void> {
  const s = db().settings;
  await browser.alarms.clear(ALARM);
  // รอบแรกตอนเปิดเบราว์เซอร์ตรวจเองแล้ว (ถ้าข้อมูลเก่า) → นาฬิกาเริ่มนับเต็มรอบ
  const period = s.intervalHours * 60;
  if (s.autoCheck) browser.alarms.create(ALARM, { delayInMinutes: period, periodInMinutes: period });
}

/* ---------------- คำสั่งจากหน้าเว็บของส่วนเสริม ---------------- */

async function handleCommand(m: Command): Promise<unknown> {
  switch (m.type) {
    case 'check-now':
      void checkGames(true);
      return true;
    case 'check-logins':
      await checkLogins(await refreshActive(), true);
      return true;
    case 'claim': {
      const g = db().games.find((x) => x.id === m.id);
      if (g) enqueue([g]);
      return !!g;
    }
    case 'claim-all':
      enqueue(claimAllCandidates());
      return true;
    case 'show-claim-tab':
      return showClaimTab(m.id);
    case 'mark-done':
      setStatus(m.id, 'claimed', 'ทำเครื่องหมายเอง');
      return true;
    case 'reset-status':
      clearStatus(m.id);
      return true;
    case 'save-settings': {
      const prev = db().settings;
      const next = normalizeSettings({ ...prev, ...m.settings, stores: { ...prev.stores, ...(m.settings.stores ?? {}) } });
      update('settings', () => next);
      await scheduleAlarm();
      await refreshActive();
      // ตัวกรองที่มีผลกับรายการ → ดึงรายการใหม่
      const refetch = (['includeDLC', 'includeNonPC'] as const).some((k) => prev[k] !== next[k]) ||
        (['epic', 'steam'] as const).some((k) => prev.stores[k] !== next.stores[k]);
      if (refetch) void checkGames();
      return true;
    }
    case 'disable-store': {
      if (!isOptionalStore(m.store)) return false;
      const store = m.store;
      update('settings', (s) => { s.stores[store] = false; });
      const own = STORE_ORIGINS[store];
      if (own.length) await browser.permissions.remove({ origins: own }).catch(() => false);
      const stillNeedGP = OPTIONAL_STORES.some((k) => k !== store && db().settings.stores[k]);
      if (!stillNeedGP) await browser.permissions.remove({ origins: GP_ORIGINS }).catch(() => false);
      await syncContentScripts();
      void checkGames();
      return true;
    }
    case 'clear-log':
      update('log', () => []);
      return true;
    case 'open-app':
      await openApp();
      return true;
  }
}

/* ---------------- ข้อความจาก content script ในแท็บกดรับ ---------------- */

function handlePage(m: PageMessage, tabId: number | undefined): unknown {
  // ทุกข้อความจากหน้าร้านต้องมาจากแท็บที่ส่วนเสริมเปิดเองเท่านั้น
  if (tabId == null || !isClaimTab(tabId)) return m.type === 'fgg-is-claim-tab' ? { claim: false } : undefined;
  switch (m.type) {
    case 'fgg-is-claim-tab':
      return { claim: true };
    case 'fgg-result':
      finish(tabId, m.status, m.detail ?? '');
      return undefined;
    case 'fgg-login': {
      const store = claimTabStore(tabId);
      if (store) setLogin(store, m.state, 'page');
      return undefined;
    }
    case 'fgg-progress': {
      const g = pendingGame(tabId);
      if (g) setStatus(g.id, 'claiming', m.detail.slice(0, 200));
      return undefined;
    }
  }
}

browser.runtime.onMessage.addListener((raw: unknown, sender: browser.runtime.MessageSender) => {
  const m = parseMessage(raw);
  if (!m) return undefined;
  const fromExtensionPage = !sender.tab || sender.url?.startsWith(browser.runtime.getURL(''));
  return ready.then(() => {
    if (isCommand(m)) return fromExtensionPage ? handleCommand(m) : undefined; // หน้าร้านสั่งงานไม่ได้
    return handlePage(m, sender.tab?.id);
  });
});

/* ---------------- เหตุการณ์ของเบราว์เซอร์ ---------------- */

browser.alarms.onAlarm.addListener((a) => {
  if (a.name === ALARM) void ready.then(() => checkGames());
});

browser.notifications.onClicked.addListener(() => void openApp());

// ผู้ใช้กดอนุญาตร้านใหม่ → เปิดร้านนั้นและตรวจเกมทันที
browser.permissions.onAdded.addListener(async () => {
  await ready;
  const granted = await grantedOptionalStores();
  update('settings', (s) => { for (const k of granted) s.stores[k] = true; });
  await syncContentScripts();
  void checkGames(true);
});
browser.permissions.onRemoved.addListener(async () => {
  await ready;
  await syncContentScripts();
  await refreshActive();
});

// ปิดเบราว์เซอร์ → เขียนข้อมูลที่ค้างให้ครบ
browser.runtime.onSuspend?.addListener(() => void flush());

void (async () => {
  await ready;
  await Promise.all([scheduleAlarm(), syncContentScripts(), refreshActive()]);
  updateBadge();
  // เปิดครั้งแรก / ข้อมูลเก่าเกินรอบตรวจ → ตรวจเลย
  const { lastCheck, settings } = db();
  if (!lastCheck || Date.now() - lastCheck > settings.intervalHours * 36e5) void checkGames();
})();
