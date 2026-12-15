/*
 * Epic Games Store — กดรับเกมฟรี
 * ทำงานเฉพาะแท็บที่ส่วนเสริมเปิดเอง (ถาม background ก่อนทุกครั้ง)
 * ไม่แตะ captcha: ถ้าเจอ captcha จะหยุดและเปิดแท็บให้คุณกดเอง
 */
'use strict';

(async () => {
  const F = window.FGG;
  if (!F || !(await F.isClaimTab())) return;

  const isPurchase = location.pathname.startsWith('/purchase');
  if (isPurchase) {
    await purchaseFrame(F);
  } else if (window.top === window) {
    await productPage(F);
  }
})();

async function productPage(F) {
  F.progress('เปิดหน้าเกมแล้ว');

  // หน้ายืนยันอายุ / เนื้อหาผู้ใหญ่
  const gate = await F.waitFor(() => F.findButton(['continue']), 4000);
  if (gate) gate.click();

  const cta = await F.waitFor(
    () => document.querySelector('[data-testid="purchase-cta-button"]'),
    40000
  );
  if (!cta) return F.report('failed', 'ไม่พบปุ่ม Get บนหน้าเกม (หน้าเว็บอาจเปลี่ยน)');

  await F.waitFor(() => {
    const t = F.textOf(cta);
    return t && !t.includes('loading');
  }, 15000);

  const t = F.textOf(cta);
  if (/in library|owned|in your library|ในคลัง/.test(t)) return F.report('owned');
  if (!/^(get|free|รับ)$/.test(t)) {
    return F.report('failed', `ปุ่มบนหน้าเกมเขียนว่า "${t}" ไม่ใช่ "Get"`);
  }

  F.progress('กด Get');
  cta.click();

  // หน้าต่างยืนยันบางอัน (เช่น นโยบายคืนเงินในบางประเทศ) อยู่ในหน้าหลัก
  const deadline = Date.now() + 150000;
  while (Date.now() < deadline) {
    await F.sleep(2000);
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog) {
      const ok = F.findButton(['i agree', 'i accept', 'accept', 'continue'], dialog);
      if (ok) ok.click();
    }
    if (/in library|owned|in your library/.test(F.textOf(cta))) {
      return F.report('claimed');
    }
  }
  // ถ้าไม่สำเร็จ background จะนับหมดเวลาเอง
}

async function purchaseFrame(F) {
  F.progress('อยู่หน้ายืนยันคำสั่งซื้อ (ราคา 0)');

  const btn = await F.waitFor(
    () =>
      document.querySelector('button.payment-order-confirm__btn:not([disabled])') ||
      F.findButton(['place order']),
    60000
  );
  if (!btn) return F.report('failed', 'ไม่พบปุ่ม Place Order');

  // ด่านความปลอดภัย: ถ้ายอดรวมไม่ใช่ 0 ห้ามกดเด็ดขาด
  const body = document.body.innerText || '';
  const totalMatch = body.match(/total\s*[:\n\r]+\s*([^\n\r]+)/i);
  if (totalMatch && /[1-9]/.test(totalMatch[1])) {
    return F.report('failed', `ยอดรวมไม่ใช่ 0 (${totalMatch[1].trim()}) — ยกเลิกเพื่อความปลอดภัย`);
  }
  if (document.querySelector('input[name*="card" i], input[autocomplete="cc-number"]')) {
    return F.report('failed', 'หน้านี้ถามข้อมูลบัตร — ยกเลิกเพื่อความปลอดภัย');
  }

  F.progress('กด Place Order');
  btn.click();

  await F.sleep(1500);
  const agree = await F.waitFor(() => F.findButton(['i accept', 'i agree', 'accept']), 6000);
  if (agree) agree.click();

  let toldUser = false;
  const res = await F.waitFor(() => {
    const txt = (document.body.innerText || '').toLowerCase();
    if (/thanks for your order|thank you for buying|order complete|thank you for your order/.test(txt)) return 'ok';
    if (F.hasCaptcha() && !toldUser) {
      toldUser = true;
      F.report('needs-user', 'เจอ captcha — กรุณากดยืนยันเองในแท็บที่เปิดไว้');
    }
    return null;
  }, 10 * 60 * 1000, 1000); // รอได้นานเผื่อคุณกำลังแก้ captcha

  if (res === 'ok') F.report('claimed');
}
