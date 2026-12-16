import { parseSteamReview } from '../../shared/review';
import type { Game } from '../../shared/types';

const STEAM_SEARCH =
  'https://store.steampowered.com/search/results/?maxprice=free&specials=1&infinite=1&count=50&l=english&cc=TH';

/** อ่านผลการค้นหาของ Steam (DOM แบบ inert — ไม่รันสคริปต์ ไม่โหลดรูป) เอาเฉพาะรายการที่ลด 100% */
export function parseSteamSearch(doc: Document): Game[] {
  const out: Game[] = [];
  for (const a of doc.querySelectorAll('a.search_result_row')) {
    const appid = a.getAttribute('data-ds-appid');
    if (!appid || !/^\d+$/.test(appid)) continue;
    const is100 =
      a.querySelector('[data-discount]')?.getAttribute('data-discount') === '100' ||
      a.querySelector('.discount_pct')?.textContent?.trim() === '-100%';
    if (!is100) continue;
    const review = parseSteamReview(a.querySelector('.search_review_summary')?.getAttribute('data-tooltip-html'));
    out.push({
      id: 'steam:' + appid,
      store: 'steam',
      source: 'steam',
      title: a.querySelector('.title')?.textContent?.trim() || 'Steam app ' + appid,
      url: `https://store.steampowered.com/app/${appid}/`,
      image: a.querySelector('img')?.getAttribute('src') ?? '',
      cover: `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header.jpg`,
      worth: a.querySelector('.discount_original_price')?.textContent?.trim() ?? '',
      endDate: null,
      reviewPct: review?.pct ?? null,
      reviewCount: review?.count ?? 0,
    });
  }
  return out;
}

export interface SteamDetails { type: string; baseGame: string; header: string }

export function parseAppDetails(json: unknown, appid: string): SteamDetails | null {
  const entry = (json as Record<string, { success?: boolean; data?: Record<string, unknown> }> | null)?.[appid];
  const data = entry?.success ? entry.data : null;
  if (!data) return null;
  const header = String(data.header_image ?? '');
  const fullgame = data.fullgame as { name?: string } | undefined;
  return {
    type: String(data.type ?? ''),
    baseGame: fullgame?.name ? String(fullgame.name) : '',
    header: /^https:\/\/[a-z0-9.-]+\.steamstatic\.com\//.test(header) ? header : '',
  };
}

export function applyDetails(g: Game, d: SteamDetails): Game {
  const out = { ...g };
  if (d.header) out.cover = d.header;
  if (d.type === 'dlc') {
    out.kind = 'dlc';
    out.baseGame = d.baseGame;
    // DLC ลด 100% ของ Steam ส่วนใหญ่ต้องผ่านตะกร้า (฿0) ไม่ใช่ปุ่ม Add to Account → ให้ผู้ใช้กดเอง
    out.manual = true;
  } else {
    out.kind = 'game';
  }
  return out;
}

// ข้อมูลจาก appdetails ไม่ค่อยเปลี่ยน → จำไว้ (จำกัดขนาด กันหน่วยความจำโต)
const detailsCache = new Map<string, SteamDetails>();
const CACHE_MAX = 300;

async function details(appid: string): Promise<SteamDetails | null> {
  const hit = detailsCache.get(appid);
  if (hit) return hit;
  try {
    const r = await fetch(
      `https://store.steampowered.com/api/appdetails?appids=${appid}&filters=basic&cc=TH&l=english`,
      { credentials: 'omit', cache: 'no-store' },
    );
    const d = r.ok ? parseAppDetails(await r.json(), appid) : null;
    if (d) {
      if (detailsCache.size >= CACHE_MAX) detailsCache.delete(detailsCache.keys().next().value!);
      detailsCache.set(appid, d);
    }
    return d;
  } catch {
    return null;
  }
}

export async function fetchSteam(): Promise<Game[]> {
  const res = await fetch(STEAM_SEARCH, { credentials: 'omit', cache: 'no-store' });
  if (!res.ok) throw new Error('Steam search HTTP ' + res.status);
  const json = (await res.json()) as { results_html?: string };
  const doc = new DOMParser().parseFromString(json.results_html ?? '', 'text/html');
  const games = parseSteamSearch(doc);
  return Promise.all(
    games.map(async (g) => {
      const d = await details(g.id.slice('steam:'.length));
      return d ? applyDetails(g, d) : g;
    }),
  );
}
