/*
 * GOG / itch.io / IndieGala — กดรับเกมฟรี
 * กดเฉพาะปุ่มที่ข้อความตรงกับรายการด้านล่างแบบตรงตัวเท่านั้น (ไม่มีทางไปกด "Buy" หรือปุ่มจ่ายเงิน)
 */
import { CONFIGS } from './generic-config';
import { bodyText, findButton, hasCaptcha, isClaimTab, progress, report, sleep, waitFor } from './kit';

void (async () => {
  if (window.top !== window) return;
  const cfg = CONFIGS.find((c) => c.test(location.hostname));
  if (!cfg || !(await isClaimTab())) return;

  progress(`เปิดหน้าเกม ${cfg.name} แล้ว`);
  await sleep(2500);
  if (cfg.owned.test(bodyText())) return void report('owned');

  let clicked = 0;
  for (let round = 0; round < 4; round++) {
    const btn = await waitFor(() => findButton(cfg.buttons), round === 0 ? 20_000 : 8000);
    if (!btn) break;
    progress(`กด "${((btn as HTMLInputElement).value || btn.innerText || '').trim()}"`);
    btn.click();
    clicked++;

    const r = await waitFor(
      () => {
        const t = bodyText();
        if (cfg.success.test(t)) return 'ok';
        if (hasCaptcha()) return 'captcha';
        if (cfg.login.test(t)) return 'login';
        return null;
      },
      8000,
      700,
    );
    if (r === 'ok') return void report('claimed');
    if (r === 'captcha') return void report('needs-user', 'เจอ captcha — กด “ยืนยันเอง” ในแดชบอร์ดแล้วแก้ captcha');
    if (r === 'login') return void report('needs-user', `ยังไม่ได้ล็อกอิน ${cfg.name} — ล็อกอินในหน้าต่างนี้ได้เลย แล้วกดรับใหม่`);
  }

  void report(
    'failed',
    clicked
      ? 'กดปุ่มแล้วแต่ยังไม่เห็นข้อความยืนยัน — ลองเปิดดูเอง'
      : 'ไม่พบปุ่มรับเกมบนหน้านี้ (โปรอาจหมดแล้ว หรือหน้าเว็บเปลี่ยน)',
  );
})();
