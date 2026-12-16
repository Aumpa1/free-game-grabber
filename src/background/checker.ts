/* ดึงรายการเกมฟรีจากทุกแหล่ง รวมกัน แจ้งเกมใหม่ และส่งเข้าคิวรับอัตโนมัติ */
import { isDone } from '../shared/format';
import { passesReview } from '../shared/review';
import { STORE_NAME, canClaim, type StoreId } from '../shared/stores';
import type { Game } from '../shared/types';
import { enqueue } from './claimer';
import { addLog, db, rt, setRuntime, update } from './db';
import { checkLogins, confirmedOut } from './logins';
import { notify } from './notify';
import { activeStores, hasGamerPower } from './permissions';
import { fetchEpic } from './sources/epic';
import { fetchGamerPower } from './sources/gamerpower';
import { mergeGames } from './sources/merge';
import { fetchSteam } from './sources/steam';
import { updateBadge } from './status';

/** เกมที่รับไม่สำเร็จ ลองอัตโนมัติใหม่หลังจากนี้ */
const RETRY_AFTER_MS = 12 * 60 * 60 * 1000;

export async function refreshActive() {
  const active = await activeStores(db().settings);
  setRuntime({ active });
  return active;
}

let inFlight: Promise<void> | null = null;

/** ตรวจเกมฟรี — ถ้ากำลังตรวจอยู่ คืนงานเดิม (ไม่ยิงซ้ำ) */
export function checkGames(manual = false): Promise<void> {
  inFlight ??= run(manual).finally(() => {
    inFlight = null;
    setRuntime({ checking: false });
  });
  return inFlight;
}

async function run(manual: boolean): Promise<void> {
  setRuntime({ checking: true });
  const settings = db().settings;
  const active = await refreshActive();
  void checkLogins(active, manual);

  const fail = (name: string) => (e: unknown) => {
    addLog(`ดึงรายการ ${name} ไม่ได้: ${e instanceof Error ? e.message : String(e)}`);
    return [] as Game[];
  };
  const [epic, steam, gp] = await Promise.all([
    active.epic ? fetchEpic().catch(fail('Epic')) : [],
    active.steam ? fetchSteam().catch(fail('Steam')) : [],
    (await hasGamerPower())
      ? fetchGamerPower(settings.includeNonPC, db().gpResolved)
          .then((r) => {
            update('gpResolved', () => r.resolved);
            return r.games;
          })
          .catch(fail('GamerPower'))
      : [],
  ]);

  const { games, hiddenDLC } = mergeGames([epic, steam, gp], active, settings.includeDLC);
  const prevIds = new Set(db().games.map((g) => g.id));
  update('games', () => games);
  update('hiddenDLC', () => hiddenDLC);
  update('lastCheck', () => Date.now());

  const statuses = db().statuses;
  const fresh = games.filter((g) => !prevIds.has(g.id) && !isDone(statuses[g.id]?.status));
  if (fresh.length && prevIds.size) {
    notify(`มีเกมฟรีใหม่ ${fresh.length} เกม`, fresh.map((g) => g.title).join(', '));
  }
  addLog(`ตรวจแล้ว: พบเกมฟรี ${games.length} เกม${manual ? ' (กดตรวจเอง)' : ''}`);
  updateBadge();

  if (settings.autoClaim) autoClaim(games);
}

function autoClaim(games: readonly Game[]): void {
  const { settings, statuses } = db();
  const now = Date.now();
  const skipped = new Set<StoreId>();
  const todo = games.filter((g) => {
    if (!canClaim(g) || !passesReview(g, settings)) return false;
    if (confirmedOut(g.store)) {
      skipped.add(g.store);
      return false;
    }
    const st = statuses[g.id];
    if (!st) return true;
    if (isDone(st.status) || st.status === 'claiming') return false;
    return now - st.at > RETRY_AFTER_MS;
  });
  if (todo.length) enqueue(todo);
  if (skipped.size) {
    addLog('ข้ามการรับอัตโนมัติเพราะยังไม่ได้ล็อกอิน: ' + [...skipped].map((s) => STORE_NAME[s]).join(', '));
  }
}

/** เกมที่ "รับทั้งหมด" จะส่งเข้าคิว */
export function claimAllCandidates(): Game[] {
  const { games, statuses, settings } = db();
  return games.filter((g) => canClaim(g) && !isDone(statuses[g.id]?.status) && passesReview(g, settings));
}

export const isChecking = () => rt().checking;
