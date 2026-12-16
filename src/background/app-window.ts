/* โหมดแอป: แดชบอร์ดในหน้าต่างของตัวเอง (ไม่มีแถบแท็บ/แถบที่อยู่) — เปิดได้ทีละหน้าต่างเดียว */
const APP_URL = () => browser.runtime.getURL('ui/dashboard.html') + '?app=1';
const SIZE_KEY = 'appWindowSize';

let appWindowId: number | null = null;

export async function openApp(): Promise<void> {
  if (appWindowId != null) {
    const ok = await browser.windows
      .update(appWindowId, { focused: true, state: 'normal' })
      .then(() => true, () => false);
    if (ok) return;
    appWindowId = null;
  }
  const { [SIZE_KEY]: size } = (await browser.storage.local.get(SIZE_KEY)) as {
    appWindowSize?: { width: number; height: number };
  };
  const win = await browser.windows.create({
    url: APP_URL(),
    type: 'popup',
    width: size?.width ?? 1280,
    height: size?.height ?? 860,
  });
  appWindowId = win.id ?? null;
}

browser.windows.onRemoved.addListener((id) => {
  if (id === appWindowId) appWindowId = null;
});
