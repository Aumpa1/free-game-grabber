import type { StoreId } from '../../shared/stores';

export interface Classified { store: StoreId; key: string; url: string }

/** แปลง URL ปลายทางเป็นร้านที่รู้จัก + key สำหรับกันรายการซ้ำ (null = ร้านอื่น/ไม่รู้จัก) */
export function classify(url: string): Classified | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const h = u.hostname;
  const p = u.pathname.replace(/\/+$/, '');

  if (h === 'store.epicgames.com') {
    const m = p.match(/^(?:\/[a-z]{2}(?:-[A-Z]{2})?)?\/(p|bundles)\/([^/]+)/);
    if (!m) return null; // เช่น หน้าเกมมือถือ
    return { store: 'epic', key: `epic:${m[1]}/${m[2]}`, url: `https://store.epicgames.com/en-US/${m[1]}/${m[2]}` };
  }
  if (h === 'store.steampowered.com') {
    const m = p.match(/^\/app\/(\d+)/);
    if (!m) return null;
    return { store: 'steam', key: 'steam:' + m[1], url: `https://store.steampowered.com/app/${m[1]}/` };
  }
  if (h.endsWith('.itch.io') && /^\/[^/]+$/.test(p)) {
    return { store: 'itch', key: 'itch:' + h + p, url: `https://${h}${p}` };
  }
  if (h === 'www.gog.com' || h === 'gog.com') {
    return { store: 'gog', key: 'gog:' + p, url: 'https://www.gog.com' + (p || '/') };
  }
  if (h === 'freebies.indiegala.com' && p) {
    return { store: 'indiegala', key: 'indiegala:' + p, url: 'https://freebies.indiegala.com' + p };
  }
  return null;
}
