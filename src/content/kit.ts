/* ฟังก์ชันช่วยของ content script — ทำงานเฉพาะแท็บที่ส่วนเสริมเปิดเองเท่านั้น */
import type { PageMessage } from '../shared/messages';
import type { ClaimStatus } from '../shared/types';

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const visible = (el: Element) => el.getClientRects().length > 0;

const post = (m: PageMessage) => browser.runtime.sendMessage(m).catch(() => undefined);

/** เรียก fn ซ้ำจนได้ค่า หรือหมดเวลา (คืน null) */
export async function waitFor<T>(fn: () => T | null | undefined | false, timeout = 30_000, interval = 500): Promise<T | null> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try {
      const v = fn();
      if (v) return v;
    } catch {
      /* หน้าเว็บยังโหลดไม่เสร็จ */
    }
    await sleep(interval);
  }
  return null;
}

export const textOf = (el: Element | null | undefined): string =>
  ((el as HTMLElement | null)?.innerText || el?.textContent || '').trim().replace(/\s+/g, ' ').toLowerCase();

/** หาปุ่มที่ข้อความตรงตัวกับรายการ (ไม่จับคำบางส่วน — กันกดปุ่มซื้อผิด) */
export function findButton(texts: readonly string[], root: ParentNode = document): HTMLElement | null {
  const els = root.querySelectorAll<HTMLElement>('button, [role="button"], a, input[type="submit"], input[type="button"]');
  for (const el of els) {
    if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') continue;
    const t = el instanceof HTMLInputElement ? el.value.trim().replace(/\s+/g, ' ').toLowerCase() : textOf(el);
    if (texts.includes(t) && visible(el)) return el;
  }
  return null;
}

export const hasCaptcha = (): boolean =>
  !!document.querySelector(
    'iframe[src*="hcaptcha"], iframe[src*="captcha"], iframe[src*="talon"], .h-captcha, #h_captcha_challenge_checkout_free_prod',
  );

export const bodyText = (): string => document.body?.innerText ?? '';

export async function isClaimTab(): Promise<boolean> {
  const r = (await post({ type: 'fgg-is-claim-tab' })) as { claim?: boolean } | undefined;
  return !!r?.claim;
}

export const report = (status: ClaimStatus, detail?: string) => post({ type: 'fgg-result', status, ...(detail ? { detail } : {}) });
export const login = (state: 'in' | 'out') => post({ type: 'fgg-login', state });
export const progress = (detail: string) => post({ type: 'fgg-progress', detail });
