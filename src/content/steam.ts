/*
 * Steam — รับเกมที่ลด 100% (free to keep)
 * ใช้ปุ่ม "Add to Account" ของ Steam เอง (endpoint เดียวกับที่ปุ่มบนหน้าเว็บเรียก)
 */
import { findButton, isClaimTab, login, progress, report, sleep, waitFor } from './kit';

declare const content: { fetch: typeof fetch } | undefined;

void (async () => {
  if (!(await isClaimTab())) return;

  // หน้ายืนยันอายุ
  if (location.pathname.startsWith('/agecheck/')) {
    const year = document.querySelector<HTMLSelectElement>('#ageYear');
    if (year) {
      year.value = '1990';
      year.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const view = await waitFor(
      () => document.querySelector<HTMLElement>('#view_product_page_btn') || findButton(['view page']),
      5000,
    );
    if (view) view.click();
    else void report('needs-user', 'เจอหน้ายืนยันอายุ — กด “ยืนยันเอง” ในแดชบอร์ด');
    return;
  }

  progress('เปิดหน้าเกม Steam แล้ว');

  if (document.querySelector('.game_area_already_owned, #game_area_already_owned')) return void report('owned');

  const loggedIn = !!document.querySelector('#account_pulldown, .user_avatar, #global_actions .playerAvatar');
  void login(loggedIn ? 'in' : 'out');
  if (!loggedIn) return void report('needs-user', 'ยังไม่ได้ล็อกอิน Steam — ล็อกอินในหน้าต่างนี้ได้เลย แล้วกดรับใหม่');

  let subid: string | null = null;
  for (const a of document.querySelectorAll('a[href*="AddFreeLicense"]')) {
    const m = (a.getAttribute('href') ?? '').match(/AddFreeLicense\(\s*(\d+)/);
    if (m) {
      subid = m[1]!;
      break;
    }
  }
  if (!subid) return void report('failed', 'ไม่พบปุ่ม Add to Account (อาจไม่ใช่โปรแจกฟรีถาวร)');

  const sessionid = document.cookie.match(/(?:^|;\s*)sessionid=([^;]+)/)?.[1];
  if (!sessionid) return void report('needs-user', 'ไม่พบ session ของ Steam — ลองล็อกอินใหม่');

  // content.fetch = ส่งคำขอในบริบทของหน้า Steam (เหมือนกดปุ่มเอง)
  const pageFetch = typeof content !== 'undefined' && content?.fetch ? content.fetch.bind(content) : fetch;

  progress('กด Add to Account');
  try {
    const res = await pageFetch(`https://store.steampowered.com/freelicense/addfreelicense/${subid}`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
      body: `ajax=true&sessionid=${encodeURIComponent(sessionid)}`,
    });
    if (!res.ok) return void report('failed', 'Steam ตอบกลับ HTTP ' + res.status);
  } catch (e) {
    return void report('failed', 'ส่งคำขอไม่สำเร็จ: ' + (e instanceof Error ? e.message : String(e)));
  }

  // ตรวจซ้ำว่าเข้าคลังจริง
  await sleep(2000);
  try {
    const html = await pageFetch(location.href, { credentials: 'include', cache: 'no-store' }).then((r) => r.text());
    if (html.includes('game_area_already_owned')) return void report('claimed');
  } catch {
    /* ตรวจซ้ำไม่ได้ */
  }
  void report('failed', 'Steam รับคำขอแล้วแต่ยังไม่เห็นเกมในคลัง — ลองเปิดหน้าเกมดูเอง');
})();
