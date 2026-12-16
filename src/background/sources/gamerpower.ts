// GamerPower: API สาธารณะ (ฟรี ไม่ต้องสมัคร) รวมเกมแจกจากทุกร้าน — ใช้หาเกมจาก GOG, itch.io, IndieGala และร้านอื่น
import type { Game } from '../../shared/types';
import { classify } from './classify';

const GP_API = 'https://www.gamerpower.com/api/giveaways?type=game';

export interface GpGiveaway {
  id: number | string;
  title?: string;
  status?: string;
  platforms?: string;
  thumbnail?: string;
  image?: string;
  end_date?: string;
  instructions?: string;
  worth?: string;
  open_giveaway_url?: string;
}

export const isPC = (platforms: string): boolean => /\bPC\b|DRM-Free|Steam|Epic|GOG|Itch/i.test(platforms);

export const cleanTitle = (t: string): string =>
  t.replace(/\s*\([^)]*\)\s*(?:Key\s+)?Giveaway\s*$/i, '').replace(/\s*Giveaway\s*$/i, '');

/** แปลงรายการของ GamerPower เป็นเกม โดยใช้ URL ปลายทางจริง (ถ้ารู้) เพื่อจับคู่กับร้าน */
export function gpToGame(g: GpGiveaway, finalUrl: string | undefined): Game {
  const end = g.end_date && g.end_date !== 'N/A' ? Date.parse(String(g.end_date).replace(' ', 'T')) : NaN;
  const base = {
    title: cleanTitle(String(g.title ?? '')),
    image: g.thumbnail ?? '',
    cover: g.image || g.thumbnail || '',
    endDate: Number.isFinite(end) ? new Date(end).toISOString() : null,
    instructions: g.instructions ?? '',
    worth: g.worth && g.worth !== 'N/A' ? g.worth : '',
    source: 'gamerpower' as const,
  };
  const c = finalUrl ? classify(finalUrl) : null;
  if (c) return { ...base, id: c.key, store: c.store, url: c.url };
  const shop = String(g.title ?? '').match(/\(([^)]+)\)\s*(?:Key\s+)?Giveaway/i)?.[1] || String(g.platforms ?? '');
  return { ...base, id: 'gp:' + g.id, store: 'other', shop, url: finalUrl || String(g.open_giveaway_url ?? '') };
}

/**
 * @param resolved แคช id → URL ปลายทาง (จะได้ไม่ต้องตามลิงก์ซ้ำทุกครั้ง)
 * @returns เกม + แคชชุดใหม่ (เฉพาะรายการที่ยังแจกอยู่ — แคชไม่โตไม่สิ้นสุด)
 */
export async function fetchGamerPower(
  includeNonPC: boolean,
  resolved: Record<string, string>,
): Promise<{ games: Game[]; resolved: Record<string, string> }> {
  const res = await fetch(GP_API, { credentials: 'omit', cache: 'no-store' });
  if (!res.ok) throw new Error('GamerPower HTTP ' + res.status);
  const list = (await res.json()) as unknown;
  if (!Array.isArray(list)) return { games: [], resolved: {} };

  const next: Record<string, string> = {};
  const games = await Promise.all(
    (list as GpGiveaway[])
      .filter((g) => (!g.status || g.status === 'Active') && (includeNonPC || isPC(String(g.platforms ?? ''))))
      .map(async (g) => {
        const key = String(g.id);
        let final = resolved[key];
        if (!final && /^https:\/\/www\.gamerpower\.com\//.test(g.open_giveaway_url ?? '')) {
          try {
            // ตามลิงก์ redirect แค่เพื่อรู้ว่าปลายทางคือร้านไหน (ไม่ส่งคุกกี้ ไม่อ่านเนื้อหา)
            const r = await fetch(g.open_giveaway_url!, { credentials: 'omit' });
            r.body?.cancel().catch(() => {});
            if (r.url && !r.url.includes('gamerpower.com')) final = r.url;
          } catch {
            /* ร้านที่ไม่มีสิทธิ์เข้าถึง → ใช้ลิงก์ของ GamerPower แทน */
          }
        }
        if (final) next[key] = final;
        return gpToGame(g, final);
      }),
  );
  return { games, resolved: next };
}
