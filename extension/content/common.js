/* ฟังก์ชันช่วยที่ใช้ร่วมกันในหน้า Epic / Steam — ทำงานเฉพาะแท็บที่ส่วนเสริมเปิดเองเท่านั้น */
'use strict';

if (!window.FGG) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const visible = (el) => !!el && el.getClientRects().length > 0;

  window.FGG = {
    sleep,
    visible,

    async waitFor(fn, timeout = 30000, interval = 500) {
      const end = Date.now() + timeout;
      while (Date.now() < end) {
        try {
          const v = fn();
          if (v) return v;
        } catch (_) { /* ignore */ }
        await sleep(interval);
      }
      return null;
    },

    textOf(el) {
      return ((el && (el.innerText || el.textContent)) || '').trim().replace(/\s+/g, ' ').toLowerCase();
    },

    findButton(texts, root = document) {
      const els = root.querySelectorAll('button, [role="button"], a, input[type="submit"], input[type="button"]');
      for (const el of els) {
        if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
        const t = el.tagName === 'INPUT'
          ? String(el.value || '').trim().replace(/\s+/g, ' ').toLowerCase()
          : window.FGG.textOf(el);
        if (texts.includes(t) && visible(el)) return el;
      }
      return null;
    },

    hasCaptcha() {
      return !!document.querySelector(
        'iframe[src*="hcaptcha"], iframe[src*="captcha"], iframe[src*="talon"], .h-captcha, #h_captcha_challenge_checkout_free_prod'
      );
    },

    async isClaimTab() {
      try {
        const r = await browser.runtime.sendMessage({ type: 'fgg-is-claim-tab' });
        return !!(r && r.claim);
      } catch (_) {
        return false;
      }
    },

    report(status, detail) {
      return browser.runtime.sendMessage({ type: 'fgg-result', status, detail }).catch(() => {});
    },

    login(state) {
      return browser.runtime.sendMessage({ type: 'fgg-login', state }).catch(() => {});
    },

    progress(detail) {
      return browser.runtime.sendMessage({ type: 'fgg-progress', detail }).catch(() => {});
    },
  };
}
