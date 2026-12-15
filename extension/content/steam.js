/*
 * Steam — รับเกมที่ลด 100% (free to keep)
 * ทำงานเฉพาะแท็บที่ส่วนเสริมเปิดเอง
 * ใช้ปุ่ม "Add to Account" ของ Steam เอง (endpoint เดียวกับที่ปุ่มบนหน้าเว็บเรียก)
 */
'use strict';

(async () => {
  const F = window.FGG;
  if (!F || !(await F.isClaimTab())) return;

  // หน้ายืนยันอายุ
  if (location.pathname.startsWith('/agecheck/')) {
    const year = document.querySelector('#ageYear');
    if (year) {
      year.value = '1990';
      year.dispatchEvent(new Event('change', { bubbles: true }));
    }
    const view = await F.waitFor(
      () => document.querySelector('#view_product_page_btn') || F.findButton(['view page']),
      5000
    );
    if (view) view.click();
    else F.report('needs-user', 'เจอหน้ายืนยันอายุ — กรุณากดเอง');
    return;
  }

  F.progress('เปิดหน้าเกม Steam แล้ว');

  if (document.querySelector('.game_area_already_owned, #game_area_already_owned')) {
    return F.report('owned');
  }

  const loggedIn = !!document.querySelector('#account_pulldown, .user_avatar, #global_actions .playerAvatar');
  F.login(loggedIn ? 'in' : 'out');
  if (!loggedIn) return F.report('needs-user', 'ยังไม่ได้ล็อกอิน Steam — ล็อกอินแล้วกดรับใหม่');

  let subid = null;
  for (const a of document.querySelectorAll('a[href*="AddFreeLicense"]')) {
    const m = (a.getAttribute('href') || '').match(/AddFreeLicense\(\s*(\d+)/);
    if (m) { subid = m[1]; break; }
  }
  if (!subid) {
    return F.report('failed', 'ไม่พบปุ่ม Add to Account (อาจไม่ใช่โปรแจกฟรีถาวร)');
  }

  const sessionid = (document.cookie.match(/(?:^|;\s*)sessionid=([^;]+)/) || [])[1];
  if (!sessionid) return F.report('needs-user', 'ไม่พบ session ของ Steam — ลองล็อกอินใหม่');

  // content.fetch = ส่งคำขอในบริบทของหน้า Steam (เหมือนกดปุ่มเอง)
  const pageFetch = (typeof content !== 'undefined' && content.fetch) ? content.fetch.bind(content) : fetch;

  F.progress('กด Add to Account');
  try {
    const res = await pageFetch(
      `https://store.steampowered.com/freelicense/addfreelicense/${subid}`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: `ajax=true&sessionid=${encodeURIComponent(sessionid)}`,
      }
    );
    if (!res.ok) return F.report('failed', 'Steam ตอบกลับ HTTP ' + res.status);
  } catch (e) {
    return F.report('failed', 'ส่งคำขอไม่สำเร็จ: ' + e.message);
  }

  // ตรวจซ้ำว่าเข้าคลังจริง
  await F.sleep(2000);
  try {
    const html = await pageFetch(location.href, { credentials: 'include', cache: 'no-store' }).then((r) => r.text());
    if (html.includes('game_area_already_owned')) return F.report('claimed');
  } catch (_) { /* ignore */ }
  F.report('failed', 'Steam รับคำขอแล้วแต่ยังไม่เห็นเกมในคลัง — ลองเปิดหน้าเกมดูเอง');
})();
