/*
 * แดชบอร์ด / หน้าต่างแอป
 * แต่ละส่วนของหน้าสมัครฟังเฉพาะข้อมูลที่ตัวเองใช้ → สถานะเกมเปลี่ยน 1 เกม = วาดการ์ดใหม่ 1 ใบ ไม่ใช่ทั้งหน้า
 */
import { STATUS_TEXT, clockParts, fmtDate, isDone, msLeft, safeUrl, savingsText, shortLeft } from '../../shared/format';
import { send } from '../../shared/messages';
import {
  CLAIMABLE, LOGIN_URL, OPTIONAL_STORES, STORE_IDS, STORE_NAME, canClaim, isOptionalStore, originsFor, storeLabel,
  type StoreId,
} from '../../shared/stores';
import type { Game, HistoryItem, Settings, StatusEntry } from '../../shared/types';
import { shortcutCommand } from '../app/shortcut';
import { $, KeyedList, h, setChildrenIfChanged } from '../dom';
import { actionButtons, gameSig, gameState, openUrl, sortGames } from '../game-view';
import { get, start, watch } from '../store';
import { onTick } from '../ticker';

const isApp = new URLSearchParams(location.search).has('app');
document.body.classList.toggle('app', isApp);

/* ---------------- toasts & confetti ---------------- */

function toast(title: string, sub?: string, warn = false): void {
  const t = h('div', { class: 'toast' + (warn ? ' warn' : '') }, [h('b', { text: title }), sub ? h('span', { text: sub }) : null]);
  $('toasts').append(t);
  setTimeout(() => t.remove(), 6000);
}

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
function confetti(): void {
  if (reducedMotion.matches || document.hidden) return;
  const box = $('confetti');
  const colors = ['#c8f04a', '#3fd17f', '#6aa8ff', '#f2b23c', '#ffffff', '#d58cff'];
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 70; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = colors[i % colors.length]!;
    p.style.setProperty('--dx', (Math.random() - 0.5) * 240 + 'px');
    p.style.setProperty('--rot', Math.random() * 900 - 450 + 'deg');
    p.style.animationDuration = 1.8 + Math.random() * 1.8 + 's';
    p.style.animationDelay = Math.random() * 0.4 + 's';
    frag.append(p);
  }
  box.append(frag);
  setTimeout(() => box.replaceChildren(), 4200);
}

/* ---------------- หัวหน้า + สถิติ ---------------- */

watch(['runtime', 'lastCheck', 'games', 'statuses', 'history'], () => {
  const v = get();
  const rt = v.runtime;
  const bits: string[] = [];
  if (rt.checking) bits.push('กำลังตรวจหาเกมฟรี…');
  if (rt.running) bits.push(`กำลังรับเกม (เหลือในคิว ${rt.queued})`);
  bits.push(v.lastCheck ? 'ตรวจล่าสุด ' + fmtDate(v.lastCheck) : 'ยังไม่เคยตรวจ');
  $('status').textContent = bits.join(' · ');
  const check = $<HTMLButtonElement>('check');
  check.disabled = rt.checking;
  check.classList.toggle('busy', rt.checking);

  const notDone = v.games.filter((g) => !isDone(v.statuses[g.id]?.status));
  $('sNow').textContent = String(v.games.length);
  $('sLeft').textContent = String(notDone.length);
  $('sGot').textContent = String(v.history.filter((x) => x.status === 'claimed').length);
  $('sSaved').textContent = savingsText(v.history);
  $<HTMLButtonElement>('claimAll').disabled = !notDone.some(canClaim);
});

/* ---------------- สถานะล็อกอิน ---------------- */

const LOGIN_LABEL = { in: 'ล็อกอินแล้ว', out: 'ยังไม่ล็อกอิน', unknown: 'ไม่แน่ใจ' } as const;

watch(['logins', 'runtime'], () => {
  const v = get();
  const stores = STORE_IDS.filter((k) => CLAIMABLE.has(k) && v.runtime.active[k]);
  const key = JSON.stringify(stores.map((k) => [k, v.logins[k]?.state, v.logins[k]?.how]));
  setChildrenIfChanged($('logins'), key, () =>
    stores.map((k) => {
      const info = v.logins[k];
      const st = info?.state ?? 'unknown';
      // "out" จากการเช็กเบื้องหลังอย่างเดียวยังไม่แน่ (การกันติดตามของเบราว์เซอร์อาจบังคุกกี้)
      const guess = st === 'out' && info?.how === 'check';
      const url = LOGIN_URL[k];
      const tip =
        st === 'in' ? 'พร้อมกดรับเกมอัตโนมัติ'
        : guess ? 'เช็กเบื้องหลังไม่เห็นการล็อกอิน แต่อาจผิดได้ — จะรู้แน่ตอนกดรับเกม · คลิกเพื่อเปิดหน้าล็อกอิน'
        : st === 'out' ? 'คลิกเพื่อไปล็อกอิน — ระหว่างนี้จะไม่กดรับอัตโนมัติให้ร้านนี้'
        : 'เช็กไม่ได้แน่ชัด จะรู้ผลจริงตอนกดรับเกมครั้งแรก — คลิกเพื่อเปิดหน้าล็อกอิน';
      return h(st === 'in' ? 'span' : 'button', {
        type: st === 'in' ? null : 'button',
        class: 'login ' + (guess ? 'unknown' : st),
        title: tip,
        on: st !== 'in' && url ? { click: () => openUrl(url) } : undefined,
      }, [h('span', { class: 'dot' }), STORE_NAME[k], h('small', { text: guess ? 'อาจยังไม่ล็อกอิน' : LOGIN_LABEL[st] })]);
    }),
  );
});

/* ---------------- ชวนเปิดร้านเพิ่ม ---------------- */

/** ขอสิทธิ์ร้านเสริม — ต้องเรียกทันทีในตัวจัดการคลิก (กฎของ Firefox) background จะเปิดร้านและตรวจใหม่ให้เอง */
function requestStore(k: StoreId): Promise<boolean> {
  if (!isOptionalStore(k)) return Promise.resolve(true);
  return browser.permissions.request({ origins: originsFor(k) }).then(
    (ok) => {
      if (ok) toast(`เปิด ${STORE_NAME[k]} แล้ว`, 'กำลังดึงรายการเกม…');
      return ok;
    },
    () => false,
  );
}

watch(['runtime', 'hiddenDLC'], () => {
  const v = get();
  const off = OPTIONAL_STORES.filter((k) => !v.runtime.active[k]);
  const dlc = v.hiddenDLC;
  setChildrenIfChanged($('moreList'), JSON.stringify([off, dlc]), () => [
    ...off.map((k) =>
      h('button', {
        type: 'button', title: 'เบราว์เซอร์จะถามก่อนว่าอนุญาตให้เข้าเว็บร้านนี้ไหม',
        on: { click: () => void requestStore(k) },
      }, ['+ ' + STORE_NAME[k]]),
    ),
    dlc
      ? h('button', {
          type: 'button', title: 'DLC ใช้ได้เฉพาะคนที่มีเกมหลัก และต้องกดรับเองที่หน้าร้าน',
          on: { click: () => void send({ type: 'save-settings', settings: { includeDLC: true } }) },
        }, ['แสดง DLC ', h('small', { text: `(${dlc})` })])
      : null,
  ]);
  const parts: string[] = [];
  if (off.length) parts.push('เปิดร้านเพิ่มเพื่อดึงเกมจาก ' + off.map((k) => STORE_NAME[k]).join(', '));
  if (dlc) parts.push(`ซ่อน DLC ไว้ ${dlc} รายการ (ต้องมีเกมหลักก่อนถึงใช้ได้)`);
  $('moreText').textContent = parts.join(' · ');
  $('more').hidden = !off.length && !dlc;
});

/* ---------------- เกมเด่น (ใกล้หมดเขตที่สุด) ---------------- */

let heroEnd: string | null = null;

watch(['games', 'statuses', 'runtime', 'settings', 'logins'], () => {
  const v = get();
  const now = Date.now();
  const g = v.games
    .filter((x) => !isDone(v.statuses[x.id]?.status) && x.endDate && Date.parse(x.endDate) > now)
    .sort((a, b) => Date.parse(a.endDate!) - Date.parse(b.endDate!) || +canClaim(b) - +canClaim(a))[0];
  const hero = $('hero');
  hero.hidden = !g;
  heroEnd = g?.endDate ?? null;
  if (!g) return;
  const s = gameState(g, v);
  if (hero.dataset.k === g.id + gameSig(g, s)) return;
  hero.dataset.k = g.id + gameSig(g, s);

  const bg = safeUrl(g.cover || g.image);
  $('heroBg').style.backgroundImage = bg ? `url("${bg}")` : 'none';
  $('heroTitle').textContent = g.title;
  $('heroMeta').replaceChildren(
    ...[
      h('span', { class: 'badge static ' + g.store, text: storeLabel(g) }),
      g.worth ? h('span', {}, [h('s', { text: g.worth }), ' → ', h('b', { class: 'free', text: 'ฟรี' })]) : null,
      h('span', { class: 'muted', text: 'หมดเขต ' + fmtDate(Date.parse(g.endDate!)) }),
      s.st.status ? h('span', { class: 'muted', text: '· ' + STATUS_TEXT[s.st.status] }) : null,
    ].filter((x): x is HTMLSpanElement => !!x),
  );
  $('heroActions').replaceChildren(...actionButtons(g, s, 'big'));
  tickHero();
});

const clockEls = [...$('heroClock').querySelectorAll<HTMLElement>('b[data-u]')];
function tickHero(): void {
  if (!heroEnd) return;
  const p = clockParts(msLeft(heroEnd) ?? 0);
  for (const b of clockEls) {
    const val = p[b.dataset.u as keyof typeof p];
    if (b.textContent !== val) b.textContent = val;
  }
}

/* ---------------- ชิปกรองร้าน ---------------- */

function chipRow(box: HTMLElement, counts: Partial<Record<StoreId, number>>, total: number, current: string, pick: (k: string) => void): void {
  const keys = STORE_IDS.filter((k) => counts[k]);
  setChildrenIfChanged(box, JSON.stringify([counts, total, current]), () =>
    keys.length < 2
      ? []
      : (['all', ...keys] as const).map((key) =>
          h('button', { type: 'button', class: 'chip' + (current === key ? ' on' : ''), on: { click: () => pick(key) } }, [
            key === 'all' ? 'ทั้งหมด' : STORE_NAME[key],
            h('span', { class: 'n', text: String(key === 'all' ? total : counts[key]) }),
          ]),
        ),
  );
}

function countBy<T extends { store: StoreId }>(items: readonly T[]): Partial<Record<StoreId, number>> {
  const c: Partial<Record<StoreId, number>> = {};
  for (const x of items) c[x.store] = (c[x.store] ?? 0) + 1;
  return c;
}

/* ---------------- การ์ดเกม ---------------- */

let storeFilter = 'all';
let firstPaint = true;

function renderCard(g: Game, isNew: boolean, index: number): HTMLElement {
  const v = get();
  const s = gameState(g, v);
  const img = safeUrl(g.cover || g.image);
  const done = s.done;
  return h('article', {
    class: ['card', done && 'done', s.claiming && 'claiming', !(isNew && firstPaint) && 'noanim'].filter(Boolean).join(' '),
    style: isNew && firstPaint ? `animation-delay:${Math.min(index, 12) * 35}ms` : null,
    title: g.instructions || null,
  }, [
    h('div', { class: 'cover' }, [
      img ? h('img', { src: img, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : h('div', { class: 'noimg', text: '🎮' }),
      h('span', { class: 'badge ' + g.store, text: storeLabel(g) }),
      g.endDate ? h('span', { class: 'timer', 'data-end': g.endDate }) : null,
      done ? h('div', { class: 'done-veil' }, [h('span', { text: s.st.status === 'owned' ? 'มีในคลัง' : 'เก็บแล้ว ✓' })]) : null,
    ]),
    h('div', { class: 'body' }, [
      h('div', { class: 'title', text: g.title }),
      h('div', { class: 'price' }, [
        g.worth ? h('s', { text: g.worth }) : null,
        h('b', { text: 'ฟรี' }),
        s.review
          ? h('span', {
              class: 'review ' + (s.review.pct == null ? '' : s.review.pass ? 'good' : 'bad'),
              title: s.review.pct == null ? 'ยังไม่มีรีวิวพอ' : `รีวิวบวก ${s.review.pct}% จาก ${s.review.count.toLocaleString()} รีวิว`,
              text: s.review.pct == null ? '👍 —' : `👍 ${s.review.pct}%`,
            })
          : null,
      ]),
      h('div', { class: 'state ' + (s.st.status ?? '') }, [h('span', { class: 'dot' }), h('span', { class: 'txt', text: s.text, title: s.text })]),
      h('div', { class: 'actions' }, actionButtons(g, s, 'card')),
    ]),
  ]);
}

let cardIndex = 0;
const grid = new KeyedList<Game>(
  $('grid'),
  (g) => g.id,
  (g) => gameSig(g, gameState(g, get())),
  (g, isNew) => renderCard(g, isNew, cardIndex++),
);

function renderGrid(): void {
  const v = get();
  const counts = countBy(v.games);
  if (storeFilter !== 'all' && !counts[storeFilter as StoreId]) storeFilter = 'all';
  chipRow($('chips'), counts, v.games.length, storeFilter, (k) => {
    storeFilter = k;
    renderGrid();
  });
  const hideDone = $<HTMLInputElement>('hideDone').checked;
  const list = sortGames(
    v.games.filter((g) => (storeFilter === 'all' || g.store === storeFilter) && (!hideDone || !isDone(v.statuses[g.id]?.status))),
    v,
  );
  $('emptyNow').hidden = v.games.length > 0;
  cardIndex = 0;
  grid.update(list);
  firstPaint = false;
  tickTimers();
}
watch(['games', 'statuses', 'runtime', 'settings', 'logins'], renderGrid);
$('hideDone').addEventListener('change', renderGrid);

function tickTimers(): void {
  if ($('tab-now').hidden) return;
  const now = Date.now();
  for (const t of $('grid').querySelectorAll<HTMLElement>('.timer[data-end]')) {
    const ms = msLeft(t.dataset.end, now);
    if (ms == null) continue;
    const txt = '⏳ ' + shortLeft(ms);
    if (t.textContent !== txt) t.textContent = txt;
    t.classList.toggle('soon', ms < 864e5);
  }
}

onTick(() => {
  tickHero();
  tickTimers();
});

/* ---------------- คลัง (แบ่งหน้า — คลังใหญ่ก็ไม่หน่วง) ---------------- */

const LIB_PAGE = 120;
let libFilter = 'all';
let libLimit = LIB_PAGE;

function libRow(x: HistoryItem): HTMLElement {
  const img = safeUrl(x.image);
  const url = safeUrl(x.url);
  return h('div', { class: 'row' }, [
    img ? h('img', { src: img, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' }) : h('div', { class: 'ph' }),
    h('div', {}, [
      h('div', { class: 't', text: x.title, title: x.title }),
      h('div', {
        class: 's',
        text: [storeLabel(x), x.status === 'owned' ? 'มีอยู่แล้ว' : 'เก็บเมื่อ ' + fmtDate(x.at), x.worth ? 'มูลค่า ' + x.worth : '']
          .filter(Boolean)
          .join(' · '),
      }),
    ]),
    url ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer', text: 'เปิด' }) : null,
  ]);
}

const lib = new KeyedList<HistoryItem>($('lib'), (x) => x.id, (x) => x.status + x.at, (x) => libRow(x));

function renderLibrary(): void {
  const { history } = get();
  const q = $<HTMLInputElement>('search').value.trim().toLowerCase();
  const counts = countBy(history);
  if (libFilter !== 'all' && !counts[libFilter as StoreId]) libFilter = 'all';
  chipRow($('libChips'), counts, history.length, libFilter, (k) => {
    libFilter = k;
    libLimit = LIB_PAGE;
    renderLibrary();
  });
  const items = history.filter((x) => (libFilter === 'all' || x.store === libFilter) && (!q || x.title.toLowerCase().includes(q)));
  $('emptyLib').hidden = history.length > 0;
  lib.update(items.slice(0, libLimit));
  const more = $('libMore');
  more.hidden = items.length <= libLimit;
  more.textContent = `แสดงเพิ่ม (เหลืออีก ${items.length - libLimit})`;
}
watch(['history'], renderLibrary);
let searchTimer = 0;
$('search').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = window.setTimeout(() => {
    libLimit = LIB_PAGE;
    renderLibrary();
  }, 120);
});
$('libMore').addEventListener('click', () => {
  libLimit += LIB_PAGE;
  renderLibrary();
});

/* ---------------- บันทึก ---------------- */

watch(['log'], () => {
  const { log } = get();
  setChildrenIfChanged($('log'), String(log.length) + ':' + (log[0]?.at ?? 0), () =>
    log.map((l) => h('li', {}, [h('time', { text: fmtDate(l.at) }), h('span', { text: l.text })])),
  );
});

/* ---------------- ตั้งค่า ---------------- */

const chk = (id: string) => $<HTMLInputElement>(id);
const sel = (id: string) => $<HTMLSelectElement>(id);
const BOOL_KEYS = ['autoClaim', 'autoCheck', 'notify', 'includeDLC', 'includeNonPC'] as const;

watch(['settings', 'runtime'], () => {
  const { settings: s, runtime } = get();
  for (const k of BOOL_KEYS) chk(k).checked = s[k];
  sel('intervalHours').value = String(s.intervalHours);
  sel('intervalHours').disabled = !s.autoCheck;
  sel('steamMinReview').value = String(s.steamMinReview);
  // ร้านเสริม: ติ๊กอยู่ก็ต่อเมื่อเปิดใช้จริง (ได้สิทธิ์แล้ว)
  for (const k of STORE_IDS) chk('st-' + k).checked = isOptionalStore(k) ? runtime.active[k] : s.stores[k];
});

const save = (settings: Partial<Settings>) => void send({ type: 'save-settings', settings });

for (const k of BOOL_KEYS) chk(k).addEventListener('change', () => save({ [k]: chk(k).checked }));
sel('intervalHours').addEventListener('change', () => save({ intervalHours: Number(sel('intervalHours').value) }));
sel('steamMinReview').addEventListener('change', () => save({ steamMinReview: Number(sel('steamMinReview').value) }));
for (const k of STORE_IDS) {
  const box = chk('st-' + k);
  box.addEventListener('change', () => {
    if (!isOptionalStore(k)) {
      save({ stores: { [k]: box.checked } as Settings['stores'] });
    } else if (box.checked) {
      void requestStore(k).then((ok) => { if (!ok) box.checked = false; });
    } else {
      void send({ type: 'disable-store', store: k });
    }
  });
}

/* ---------------- โหมดแอป ---------------- */

$('openApp').hidden = isApp;
$('openApp').addEventListener('click', () => void send({ type: 'open-app' }));

let cmdCache: Promise<string> | null = null;
const cmd = () => (cmdCache ??= shortcutCommand());

$('copyShortcut').addEventListener('click', async () => {
  await navigator.clipboard.writeText(await cmd());
  $('copyDone').hidden = false;
  setTimeout(() => ($('copyDone').hidden = true), 4000);
});
$('shortcutCmd').closest('details')!.addEventListener('toggle', async (e) => {
  if ((e.target as HTMLDetailsElement).open && !$('shortcutCmd').textContent) {
    // ซ่อนไอคอนแบบ base64 ยาวๆ ไว้ ให้อ่านส่วนที่เป็นคำสั่งได้ง่าย
    $('shortcutCmd').textContent = (await cmd()).replace(/FromBase64String\('[^']{40,}'\)/, "FromBase64String('…ไอคอน PNG…')");
  }
});

/* ---------------- แจ้งผลเมื่อสถานะเปลี่ยน ---------------- */

let prev: Record<string, StatusEntry> | null = null;
watch(['statuses'], () => {
  const v = get();
  if (prev) {
    let party = false;
    for (const [id, st] of Object.entries(v.statuses)) {
      if (prev[id]?.status === st.status) continue;
      const name = v.games.find((x) => x.id === id)?.title ?? id;
      if (st.status === 'claimed') {
        toast('🎉 รับสำเร็จ!', name);
        party = true;
      } else if (st.status === 'needs-user') toast('ต้องให้คุณช่วย', `${name} — ${st.detail}`, true);
      else if (st.status === 'failed' || st.status === 'timeout') toast('รับไม่สำเร็จ', `${name} — ${st.detail}`, true);
    }
    if (party) confetti();
  }
  prev = v.statuses;
});

/* ---------------- แท็บ ---------------- */

const TABS = ['now', 'library', 'settings', 'log'];
function showTab(name: string): void {
  for (const b of document.querySelectorAll<HTMLElement>('.tabs button')) b.classList.toggle('on', b.dataset.tab === name);
  for (const p of document.querySelectorAll<HTMLElement>('.panel')) p.hidden = p.id !== 'tab-' + name;
  if (location.hash !== '#' + name) history.replaceState(null, '', location.search + '#' + name);
  if (name === 'now') tickTimers();
}
for (const b of document.querySelectorAll<HTMLElement>('.tabs button')) b.addEventListener('click', () => showTab(b.dataset.tab!));
showTab(TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'now');

$('check').addEventListener('click', () => void send({ type: 'check-now' }));
$('claimAll').addEventListener('click', () => void send({ type: 'claim-all' }));
$('clearLog').addEventListener('click', () => void send({ type: 'clear-log' }));
$('recheckLogins').addEventListener('click', () => void send({ type: 'check-logins' }));

void start().then(() => {
  void send({ type: get().lastCheck ? 'check-logins' : 'check-now' });
});
