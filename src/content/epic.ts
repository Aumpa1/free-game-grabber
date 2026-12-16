/*
 * Epic Games Store — กดรับเกมฟรี
 * ทำงานเฉพาะแท็บที่ส่วนเสริมเปิดเอง · ไม่แตะ captcha: เจอแล้วหยุดรอให้คุณกดเอง
 */
import { findButton, hasCaptcha, isClaimTab, login, progress, report, sleep, textOf, waitFor } from './kit';

void (async () => {
  if (!(await isClaimTab())) return;
  if (location.pathname.startsWith('/purchase')) await purchaseFrame();
  else if (window.top === window) await productPage();
})();

async function productPage(): Promise<void> {
  progress('เปิดหน้าเกมแล้ว');

  // แถบเมนูของ Epic บอกสถานะล็อกอินไว้ใน attribute isloggedin
  const nav = await waitFor(() => {
    const n = document.querySelector('egs-navigation');
    return n?.hasAttribute('isloggedin') ? n : null;
  }, 15_000);
  if (nav) {
    const loggedIn = nav.getAttribute('isloggedin') === 'true';
    void login(loggedIn ? 'in' : 'out');
    if (!loggedIn) return void report('needs-user', 'ยังไม่ได้ล็อกอิน Epic — ล็อกอินในหน้าต่างนี้ได้เลย แล้วกดรับใหม่');
  }

  // หน้ายืนยันอายุ / เนื้อหาผู้ใหญ่
  const gate = await waitFor(() => findButton(['continue']), 4000);
  gate?.click();

  const cta = await waitFor(() => document.querySelector<HTMLElement>('[data-testid="purchase-cta-button"]'), 40_000);
  if (!cta) return void report('failed', 'ไม่พบปุ่ม Get บนหน้าเกม (หน้าเว็บอาจเปลี่ยน)');

  await waitFor(() => {
    const t = textOf(cta);
    return t && !t.includes('loading');
  }, 15_000);

  const t = textOf(cta);
  if (/in library|owned|in your library|ในคลัง/.test(t)) return void report('owned');
  if (!/^(get|free|รับ)$/.test(t)) return void report('failed', `ปุ่มบนหน้าเกมเขียนว่า "${t}" ไม่ใช่ "Get"`);

  progress('กด Get');
  cta.click();

  // หน้าต่างยืนยันบางอัน (เช่น นโยบายคืนเงินในบางประเทศ) อยู่ในหน้าหลัก
  const deadline = Date.now() + 150_000;
  while (Date.now() < deadline) {
    await sleep(2000);
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog) findButton(['i agree', 'i accept', 'accept', 'continue'], dialog)?.click();
    if (/in library|owned|in your library/.test(textOf(cta))) return void report('claimed');
  }
  // ไม่สำเร็จ → background นับหมดเวลาเอง
}

async function purchaseFrame(): Promise<void> {
  progress('อยู่หน้ายืนยันคำสั่งซื้อ (ราคา 0)');

  const btn = await waitFor(
    () =>
      document.querySelector<HTMLElement>('button.payment-order-confirm__btn:not([disabled])') ||
      findButton(['place order']),
    60_000,
  );
  if (!btn) return void report('failed', 'ไม่พบปุ่ม Place Order');

  // ด่านความปลอดภัย: ยอดรวมไม่ใช่ 0 หรือหน้าถามข้อมูลบัตร → ห้ามกดเด็ดขาด
  const total = (document.body.innerText || '').match(/total\s*[:\n\r]+\s*([^\n\r]+)/i);
  if (total && /[1-9]/.test(total[1]!)) {
    return void report('failed', `ยอดรวมไม่ใช่ 0 (${total[1]!.trim()}) — ยกเลิกเพื่อความปลอดภัย`);
  }
  if (document.querySelector('input[name*="card" i], input[autocomplete="cc-number"]')) {
    return void report('failed', 'หน้านี้ถามข้อมูลบัตร — ยกเลิกเพื่อความปลอดภัย');
  }

  progress('กด Place Order');
  btn.click();

  await sleep(1500);
  (await waitFor(() => findButton(['i accept', 'i agree', 'accept']), 6000))?.click();

  let told = false;
  const res = await waitFor(
    () => {
      const txt = (document.body.innerText || '').toLowerCase();
      if (/thanks for your order|thank you for buying|order complete|thank you for your order/.test(txt)) return 'ok';
      if (hasCaptcha() && !told) {
        told = true;
        void report('needs-user', 'เจอ captcha — กด “ยืนยันเอง” ในแดชบอร์ดแล้วแก้ captcha');
      }
      return null;
    },
    10 * 60_000, // รอได้นานเผื่อคุณกำลังแก้ captcha
    1000,
  );
  if (res === 'ok') void report('claimed');
}
