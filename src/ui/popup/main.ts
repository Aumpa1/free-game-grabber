// popup บนแถบเครื่องมือ — ดูเร็วๆ + ปุ่มลัด (ตั้งค่าทั้งหมดอยู่ในแอป)
import { STATUS_TEXT, fmtShort, safeUrl } from '../../shared/format';
import { send } from '../../shared/messages';
import { STORE_IDS, STORE_NAME, canClaim, storeLabel, type StoreId } from '../../shared/stores';
import type { Game } from '../../shared/types';
import { $, KeyedList, h, setChildrenIfChanged } from '../dom';
import { actionButtons, gameSig, gameState, sortGames } from '../game-view';
import { get, start, watch } from '../store';

let filter = 'all';

watch(['runtime', 'lastCheck', 'logins', 'games', 'statuses'], () => {
  const v = get();
  const rt = v.runtime;
  $('meta').textContent =
    (rt.checking ? 'กำลังตรวจ… · ' : '') +
    (rt.running ? `กำลังรับเกม (เหลือในคิว ${rt.queued}) · ` : '') +
    (v.lastCheck ? 'ตรวจล่าสุด ' + fmtShort(v.lastCheck) : 'ยังไม่เคยตรวจ');
  $<HTMLButtonElement>('check').disabled = rt.checking;
  $<HTMLButtonElement>('claimAll').disabled = !v.games.some((g) => canClaim(g) && !gameState(g, v).done);

  const out = STORE_IDS.filter((k) => rt.active[k] && v.logins[k]?.state === 'out' && v.logins[k]?.how !== 'check');
  $('loginWarn').hidden = !out.length;
  $('loginWarn').textContent = out.length ? '⚠ ยังไม่ได้ล็อกอิน: ' + out.map((k) => STORE_NAME[k]).join(', ') : '';
});

function renderRow(g: Game): HTMLElement {
  const v = get();
  const s = gameState(g, v);
  const img = safeUrl(g.image || g.cover);
  const detail = !s.done && s.text !== 'พร้อมรับ' && s.text !== STATUS_TEXT[s.st.status!] ? s.text : '';
  return h('li', { class: 'game' + (s.done ? ' done' : '') }, [
    img ? h('img', { src: img, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : h('img', { alt: '' }),
    h('div', {}, [
      h('div', { class: 'title', title: g.instructions ? `${g.title}\n\n${g.instructions}` : g.title, text: g.title }),
      h('div', { class: 'sub' }, [
        h('span', { class: 'store', text: storeLabel(g) }),
        g.worth ? ' · ปกติ ' + g.worth : null,
        g.endDate ? ' · ถึง ' + fmtShort(Date.parse(g.endDate)) : null,
        s.st.status ? h('span', { class: 'pill ' + s.st.status, text: STATUS_TEXT[s.st.status] }) : null,
      ]),
      detail ? h('div', { class: 'detail', title: detail, text: detail }) : null,
    ]),
    h('div', { class: 'btns' }, actionButtons(g, s, 'small')),
  ]);
}

const list = new KeyedList<Game>($('games'), (g) => g.id, (g) => gameSig(g, gameState(g, get())), renderRow);

function renderList(): void {
  const v = get();
  const counts: Partial<Record<StoreId, number>> = {};
  for (const g of v.games) counts[g.store] = (counts[g.store] ?? 0) + 1;
  if (filter !== 'all' && !counts[filter as StoreId]) filter = 'all';
  const keys = STORE_IDS.filter((k) => counts[k]);
  setChildrenIfChanged($('filters'), JSON.stringify([counts, filter]), () =>
    keys.length < 2
      ? []
      : (['all', ...keys] as const).map((key) =>
          h('button', {
            type: 'button', class: filter === key ? 'on' : '',
            text: key === 'all' ? `ทั้งหมด ${v.games.length}` : `${STORE_NAME[key]} ${counts[key]}`,
            on: { click: () => { filter = key; renderList(); } },
          }),
        ),
  );
  $('empty').hidden = v.games.length > 0;
  list.update(sortGames(v.games.filter((g) => filter === 'all' || g.store === filter), v));
}
watch(['games', 'statuses', 'runtime', 'settings', 'logins'], renderList);

$('check').addEventListener('click', () => void send({ type: 'check-now' }));
$('claimAll').addEventListener('click', () => void send({ type: 'claim-all' }));
$('openApp').addEventListener('click', () => {
  void send({ type: 'open-app' });
  window.close();
});
$('openTab').addEventListener('click', () => {
  void browser.tabs.create({ url: browser.runtime.getURL('ui/dashboard.html') });
  window.close();
});

void start().then(() => {
  if (!get().lastCheck) void send({ type: 'check-now' });
});
