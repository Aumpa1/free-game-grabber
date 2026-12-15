/*
 * GOG / itch.io / IndieGala — กดรับเกมฟรี
 * ทำงานเฉพาะแท็บที่ส่วนเสริมเปิดเอง
 * กดเฉพาะปุ่มที่ข้อความตรงกับรายการด้านล่างแบบตรงตัวเท่านั้น (ไม่มีทางไปกด "Buy" หรือปุ่มจ่ายเงิน)
 */
'use strict';

(async () => {
  const F = window.FGG;
  if (!F || window.top !== window) return;

  const host = location.hostname;
  const CONFIGS = [
    {
      name: 'itch.io',
      test: () => host.endsWith('.itch.io'),
      buttons: ['download or claim', 'claim', 'claim game', 'claim now', 'claim it now', 'claim it'],
      owned: /you own this|you claimed this|already own this/i,
      success: /you own this|you claimed this|added to your library|game claimed/i,
      login: /log in to claim|log in to continue/i,
    },
    {
      name: 'GOG',
      test: () => host === 'www.gog.com' || host === 'gog.com',
      buttons: ['add to library', 'claim', 'claim game', 'claim now', 'get it free', 'get for free', 'get free'],
      owned: /\bin library\b|already in your library|\bowned\b/i,
      success: /\bin library\b|added to (your )?library|game claimed|claimed successfully|successfully claimed/i,
      login: /sign in to claim|log in to claim/i,
    },
    {
      name: 'IndieGala',
      test: () => host === 'freebies.indiegala.com',
      buttons: ['add to library', 'add to your library', 'add to my library', 'claim', 'get it free', 'get it now'],
      owned: /already in your library|you already own/i,
      success: /added to your library|already in your library|successfully added/i,
      login: /please log ?in|log ?in to (add|claim|get)|login to (add|claim|get)/i,
    },
  ];
  const cfg = CONFIGS.find((c) => c.test());
  if (!cfg || !(await F.isClaimTab())) return;

  const bodyText = () => (document.body ? document.body.innerText || '' : '');

  F.progress(`เปิดหน้าเกม ${cfg.name} แล้ว`);
  await F.sleep(2500);

  if (cfg.owned.test(bodyText())) return F.report('owned');

  let clicked = 0;
  for (let round = 0; round < 4; round++) {
    const btn = await F.waitFor(() => F.findButton(cfg.buttons), round === 0 ? 20000 : 8000);
    if (!btn) break;

    F.progress(`กด "${(btn.value || btn.innerText || '').trim()}"`);
    btn.click();
    clicked++;

    const r = await F.waitFor(() => {
      const t = bodyText();
      if (cfg.success.test(t)) return 'ok';
      if (F.hasCaptcha()) return 'captcha';
      if (cfg.login && cfg.login.test(t)) return 'login';
      return null;
    }, 8000, 700);

    if (r === 'ok') return F.report('claimed');
    if (r === 'captcha') return F.report('needs-user', 'เจอ captcha — กรุณากดเองในแท็บที่เปิดไว้');
    if (r === 'login') return F.report('needs-user', `ยังไม่ได้ล็อกอิน ${cfg.name} — ล็อกอินแล้วกดรับใหม่`);
  }

  if (!clicked) {
    return F.report('failed', 'ไม่พบปุ่มรับเกมบนหน้านี้ (โปรอาจหมดแล้ว หรือหน้าเว็บเปลี่ยน)');
  }
  F.report('failed', 'กดปุ่มแล้วแต่ยังไม่เห็นข้อความยืนยัน — ลองเปิดดูเอง');
})();
