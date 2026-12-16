import { GP_ORIGINS, OPTIONAL_STORES, STORE_IDS, isOptionalStore, originsFor, type StoreId } from '../shared/stores';
import type { RuntimeState, Settings } from '../shared/types';

export async function hasStorePermission(store: StoreId): Promise<boolean> {
  if (!isOptionalStore(store)) return true;
  return browser.permissions.contains({ origins: originsFor(store) });
}

export const hasGamerPower = (): Promise<boolean> => browser.permissions.contains({ origins: GP_ORIGINS });

/** ร้านที่เปิดใช้จริง = ติ๊กไว้ในตั้งค่า และได้รับสิทธิ์แล้ว */
export async function activeStores(settings: Settings): Promise<RuntimeState['active']> {
  const entries = await Promise.all(
    STORE_IDS.map(async (k) => [k, settings.stores[k] && (await hasStorePermission(k))] as const),
  );
  return Object.fromEntries(entries) as RuntimeState['active'];
}

/** ร้านเสริมที่ผู้ใช้เพิ่งให้สิทธิ์ */
export async function grantedOptionalStores(): Promise<StoreId[]> {
  const out: StoreId[] = [];
  for (const k of OPTIONAL_STORES) if (await hasStorePermission(k)) out.push(k);
  return out;
}

// สคริปต์กดรับของ GOG / itch.io / IndieGala ลงทะเบียนเฉพาะร้านที่ได้รับสิทธิ์แล้ว
const GENERIC_MATCHES = ['https://www.gog.com/*', 'https://*.itch.io/*', 'https://freebies.indiegala.com/*'];
let registered: browser.contentScripts.RegisteredContentScript | null = null;

export async function syncContentScripts(): Promise<void> {
  if (registered) {
    await registered.unregister().catch(() => {});
    registered = null;
  }
  const matches: string[] = [];
  for (const m of GENERIC_MATCHES) if (await browser.permissions.contains({ origins: [m] })) matches.push(m);
  if (!matches.length) return;
  registered = await browser.contentScripts.register({
    matches,
    js: [{ file: 'content/generic.js' }],
    runAt: 'document_idle',
  });
}
