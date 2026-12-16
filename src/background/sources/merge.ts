import type { StoreId } from '../../shared/stores';
import type { Game } from '../../shared/types';

const FILL_KEYS = ['worth', 'cover', 'image', 'instructions', 'endDate'] as const;

/**
 * รวมรายการจากหลายแหล่ง — แหล่งที่มาก่อนถือเป็นหลัก รายการซ้ำใช้เติมข้อมูลที่ขาด
 * แล้วกรองร้านที่ปิดอยู่ และซ่อน DLC (ถ้าไม่ได้เลือก "รวม DLC")
 */
export function mergeGames(
  lists: readonly (readonly Game[])[],
  active: Readonly<Record<StoreId, boolean>>,
  includeDLC: boolean,
): { games: Game[]; hiddenDLC: number } {
  const byId = new Map<string, Game>();
  for (const list of lists) {
    for (const g of list) {
      if (!active[g.store]) continue;
      const first = byId.get(g.id);
      if (!first) {
        byId.set(g.id, { ...g });
        continue;
      }
      for (const k of FILL_KEYS) if (!first[k] && g[k]) Object.assign(first, { [k]: g[k] });
    }
  }
  const all = [...byId.values()];
  const games = includeDLC ? all : all.filter((g) => g.kind !== 'dlc');
  return { games, hiddenDLC: all.length - games.length };
}
