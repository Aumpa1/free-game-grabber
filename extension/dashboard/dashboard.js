'use strict';
// แดชบอร์ดเต็มจอ — สร้าง DOM ด้วย textContent ทั้งหมด (ไม่ใช้ innerHTML) กันโค้ดแปลกปลอมจากข้อมูลภายนอก

const $ = (id) => document.getElementById(id);
const send = (msg) => browser.runtime.sendMessage(msg);

const STORE_NAME = { epic: 'Epic', steam: 'Steam', gog: 'GOG', itch: 'itch.io', indiegala: 'IndieGala', other: 'ร้านอื่น' };
const CLAIMABLE = new Set(['epic', 'steam', 'gog', 'itch', 'indiegala']);
// DLC ที่ต้องผ่านตะกร้า/ชำระเงิน (฿0) → ไม่กดให้อัตโนมัติ ให้ผู้ใช้กดเองที่หน้าร้าน
const canClaim = (g) => CLAIMABLE.has(g.store) && !g.manual;
const DONE = new Set(['claimed', 'owned']);
const STATUS_TEXT = {
  claimed: 'รับแล้ว', owned: 'มีในคลังอยู่แล้ว', claiming: 'กำลังรับ…', 'needs-user': 'ต้องให้คุณช่วย',
  failed: 'ไม่สำเร็จ', timeout: 'หมดเวลา', cancelled: 'ยกเลิก',
};

let S = null;               // state ล่าสุดจาก background
let prevStatuses = null;    // ไว้จับว่าเกมไหนเพิ่งรับสำเร็จ
let storeFilter = 'all';
let libFilter = 'all';
const seenCards = new Set();

/* ---------------- helpers ---------------- */

function el(tag, props = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else e.setAttribute(k, v);
  }
  for (const c of children) if (c != null && c !== false) e.append(c);
  return e;
}

const safeUrl = (u) => (/^https:\/\/[^\s"'()<>\\]+$/.test(u || '') ? u : '');

function fmtDate(ts) {
  return new Date(ts).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
}

function left(endIso) {
  const ms = Date.parse(endIso) - Date.now();
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, ms);
}

function shortLeft(ms) {
  const d = Math.floor(ms / 864e5);
  const h = Math.floor((ms % 864e5) / 36e5);
  const m = Math.floor((ms % 36e5) / 6e4);
  const s = Math.floor((ms % 6e4) / 1e3);
  if (ms <= 0) return 'หมดเขตแล้ว';
  if (d > 0) return `${d} วัน ${h} ชม.`;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** "$4.99" / "THB 590.00" / "฿199.00" → { cur, n } */
function parseWorth(str) {
  const m = String(str || '').match(/^\s*([^\d\s.,-]*)\s*([\d.,]+)\s*([^\d\s.,]*)\s*$/);
  if (!m) return null;
  let cur = (m[1] || m[3] || '$').toUpperCase();
  if (cur === 'THB') cur = '฿';
  if (cur === 'USD' || cur === 'US$') cur = '$';
  const raw = m[2];
  const n = parseFloat(/,\d{2}$/.test(raw) && !raw.includes('.') ? raw.replace(',', '.') : raw.replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? { cur, n } : null;
}

function savingsText(history) {
  const totals = {};
  for (const h of history) {
    if (h.status !== 'claimed') continue;
    const w = parseWorth(h.worth);
    if (w) totals[w.cur] = (totals[w.cur] || 0) + w.n;
  }
  const parts = Object.entries(totals)
    .sort((a, b) => b[1] - a[1])
    .map(([c, v]) => c + v.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: v % 1 ? 2 : 0 }));
  return parts.length ? parts.join(' + ') : '—';
}

/* ---------------- toasts & confetti ---------------- */

function toast(title, sub, warn) {
  const t = el('div', { class: 'toast' + (warn ? ' warn' : '') }, [el('b', { text: title }), sub ? el('span', { text: sub }) : null]);
  $('toasts').append(t);
  setTimeout(() => t.remove(), 6000);
}

function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const box = $('confetti');
  const colors = ['#c8f04a', '#3fd17f', '#6aa8ff', '#f2b23c', '#ffffff', '#d58cff'];
  for (let i = 0; i < 110; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = colors[i % colors.length];
    p.style.setProperty('--dx', (Math.random() - 0.5) * 240 + 'px');
    p.style.setProperty('--rot', (Math.random() * 900 - 450) + 'deg');
    p.style.animationDuration = 1.8 + Math.random() * 1.8 + 's';
    p.style.animationDelay = Math.random() * 0.4 + 's';
    box.append(p);
    setTimeout(() => p.remove(), 4200);
  }
}

/* ---------------- render ---------------- */

function statusOf(id) {
  return (S.statuses && S.statuses[id]) || {};
}

function renderHeader() {
  const bits = [];
  if (S.checking) bits.push('กำลังตรวจหาเกมฟรี…');
  if (S.running) bits.push(`กำลังรับเกม (เหลือในคิว ${S.queued})`);
  bits.push(S.lastCheck ? 'ตรวจล่าสุด ' + fmtDate(S.lastCheck) : 'ยังไม่เคยตรวจ');
  $('status').textContent = bits.join(' · ');
  $('check').disabled = S.checking;
  $('check').classList.toggle('busy', S.checking);

  const notDone = S.games.filter((g) => !DONE.has(statusOf(g.id).status));
  $('sNow').textContent = S.games.length;
  $('sLeft').textContent = notDone.length;
  $('sGot').textContent = S.history.filter((h) => h.status === 'claimed').length;
  $('sSaved').textContent = savingsText(S.history);
  $('claimAll').disabled = !notDone.some((g) => canClaim(g));
}

function renderLogins() {
  const box = $('logins');
  box.replaceChildren();
  const label = { in: 'ล็อกอินแล้ว', out: 'ยังไม่ล็อกอิน', unknown: 'ไม่แน่ใจ' };
  for (const k of ['epic', 'steam', 'gog', 'itch', 'indiegala']) {
    if (!S.active || !S.active[k]) continue;
    const info = (S.logins && S.logins[k]) || {};
    const st = info.state || 'unknown';
    // "out" จากการเช็กเบื้องหลังอย่างเดียวยังไม่แน่ (การกันติดตามของเบราว์เซอร์อาจบังคุกกี้)
    const guess = st === 'out' && info.how === 'check';
    const url = S.loginUrls && S.loginUrls[k];
    const tip = st === 'in' ? 'พร้อมกดรับเกมอัตโนมัติ'
      : guess ? 'เช็กเบื้องหลังไม่เห็นการล็อกอิน แต่อาจผิดได้ — จะรู้แน่ตอนกดรับเกม · คลิกเพื่อเปิดหน้าล็อกอิน'
      : st === 'out' ? 'คลิกเพื่อไปล็อกอิน — ระหว่างนี้จะไม่กดรับอัตโนมัติให้ร้านนี้'
      : 'เช็กไม่ได้แน่ชัด จะรู้ผลจริงตอนกดรับเกมครั้งแรก — คลิกเพื่อเปิดหน้าล็อกอิน';
    const pill = el(st === 'in' ? 'span' : 'button', {
      type: st === 'in' ? null : 'button',
      class: 'login ' + (guess ? 'unknown' : st), title: tip,
      on: st !== 'in' && url ? { click: () => browser.tabs.create({ url }) } : undefined,
    }, [el('span', { class: 'dot' }), document.createTextNode(STORE_NAME[k]),
      el('small', { text: guess ? 'อาจยังไม่ล็อกอิน' : label[st] })]);
    box.append(pill);
  }
}

// ร้านเสริมที่ต้องขอสิทธิ์ก่อน — ต้องตรงกับ STORE_ORIGINS ใน background.js
const GP_ORIGINS = ['https://www.gamerpower.com/*'];
const STORE_ORIGINS = {
  gog: ['https://www.gog.com/*', 'https://menu.gog.com/*', 'https://login.gog.com/*'],
  itch: ['https://*.itch.io/*'],
  indiegala: ['https://freebies.indiegala.com/*', 'https://www.indiegala.com/*'],
  other: [],
};

/** แถบชวนเปิดร้านเพิ่ม + บอกว่าซ่อน DLC ไว้กี่รายการ */
function renderMore() {
  const list = $('moreList');
  list.replaceChildren();
  const off = Object.keys(STORE_ORIGINS).filter((k) => !(S.active && S.active[k]));
  for (const k of off) {
    list.append(el('button', {
      type: 'button',
      title: 'เบราว์เซอร์จะถามก่อนว่าอนุญาตให้เข้าเว็บร้านนี้ไหม',
      on: {
        click: () => {
          // ต้องเรียก request ทันทีในตัวจัดการคลิก (กฎของ Firefox) — background จะเปิดร้านและตรวจใหม่ให้เอง
          browser.permissions.request({ origins: [...STORE_ORIGINS[k], ...GP_ORIGINS] })
            .then((ok) => { if (ok) toast(`เปิด ${STORE_NAME[k]} แล้ว`, 'กำลังดึงรายการเกม…'); })
            .catch(() => {});
        },
      },
    }, ['+ ' + STORE_NAME[k]]));
  }
  const dlc = S.hiddenDLC || 0;
  if (dlc) {
    list.append(el('button', {
      type: 'button',
      title: 'DLC ใช้ได้เฉพาะคนที่มีเกมหลัก และต้องกดรับเองที่หน้าร้าน',
      on: { click: () => send({ type: 'save-settings', settings: { includeDLC: true } }) },
    }, ['แสดง DLC ', el('small', { text: `(${dlc})` })]));
  }
  const parts = [];
  if (off.length) parts.push('เปิดร้านเพิ่มเพื่อดึงเกมจาก ' + off.map((k) => STORE_NAME[k]).join(', '));
  if (dlc) parts.push(`ซ่อน DLC ไว้ ${dlc} รายการ (ต้องมีเกมหลักก่อนถึงใช้ได้)`);
  $('moreText').textContent = parts.join(' · ');
  $('more').hidden = !list.children.length;
}

function reviewInfo(g) {
  if (g.store !== 'steam') return null;
  const min = Number(S.settings && S.settings.steamMinReview) || 0;
  const pct = typeof g.reviewPct === 'number' ? g.reviewPct : null;
  const pass = !min || (pct != null && pct >= min);
  return { pct, min, pass, count: g.reviewCount || 0 };
}

function actionButtons(g, big) {
  const st = statusOf(g.id);
  const done = DONE.has(st.status);
  const out = [];
  const waiting = !done && S.waiting && S.waiting.includes(g.id);
  if (waiting) {
    // หน้าเกมรออยู่ในหน้าต่างเบื้องหลัง (captcha / ล็อกอิน) — เปิดขึ้นมาเฉพาะตอนผู้ใช้กด
    out.push(el('button', {
      type: 'button', class: 'cta warn', text: big ? 'เปิดให้ฉันยืนยัน' : 'ยืนยันเอง',
      title: 'เปิดหน้าที่รออยู่ขึ้นมา (เช่น captcha) แก้เสร็จแล้วระบบรับต่อเองและปิดหน้าต่างให้',
      on: { click: () => send({ type: 'show-claim-tab', id: g.id }) },
    }));
  } else if (!done && canClaim(g)) {
    out.push(el('button', {
      type: 'button', class: 'cta', text: st.status === 'claiming' ? 'กำลังรับ…' : big ? 'รับเลยตอนนี้' : 'รับ',
      disabled: st.status === 'claiming' ? '' : null,
      on: { click: () => send({ type: 'claim', id: g.id }) },
    }));
  }
  if (!done && !canClaim(g)) {
    out.push(el('button', {
      type: 'button', class: 'ghost', text: 'รับแล้ว', title: 'ทำเครื่องหมายว่ารับเกมนี้แล้ว',
      on: { click: () => send({ type: 'mark-done', id: g.id }) },
    }));
  }
  out.push(el('button', {
    type: 'button', class: 'ghost', text: 'เปิดหน้าร้าน',
    on: { click: () => browser.tabs.create({ url: g.url }) },
  }));
  if (st.status && st.status !== 'claiming' && !big) {
    out.push(el('button', {
      type: 'button', class: 'ghost', text: '↺', title: 'ล้างสถานะ ให้ลองรับใหม่',
      on: { click: () => send({ type: 'reset-status', id: g.id }) },
    }));
  }
  return out;
}

function renderHero() {
  const now = Date.now();
  const candidates = S.games
    .filter((g) => !DONE.has(statusOf(g.id).status) && g.endDate && Date.parse(g.endDate) > now)
    .sort((a, b) => Date.parse(a.endDate) - Date.parse(b.endDate) || (canClaim(b) - canClaim(a)));
  const g = candidates[0];
  const hero = $('hero');
  hero.hidden = !g;
  if (!g) return;
  hero.dataset.end = g.endDate;
  const bg = safeUrl(g.cover || g.image);
  $('heroBg').style.backgroundImage = bg ? `url("${bg}")` : 'none';
  $('heroTitle').textContent = g.title;
  const st = statusOf(g.id);
  $('heroMeta').replaceChildren(...[
    el('span', { class: 'badge ' + g.store, style: 'position:static', text: g.store === 'other' && g.shop ? g.shop : STORE_NAME[g.store] }),
    g.worth ? el('span', {}, [el('s', { text: g.worth }), document.createTextNode(' → '), el('b', { style: 'color:var(--lime)', text: 'ฟรี' })]) : null,
    el('span', { class: 'muted', text: 'หมดเขต ' + fmtDate(Date.parse(g.endDate)) }),
    st.status ? el('span', { class: 'muted', text: '· ' + (STATUS_TEXT[st.status] || st.status) }) : null,
  ].filter(Boolean));
  $('heroActions').replaceChildren(...actionButtons(g, true));
  tickHero();
}

function tickHero() {
  const hero = $('hero');
  if (hero.hidden) return;
  const ms = left(hero.dataset.end) || 0;
  const parts = {
    d: Math.floor(ms / 864e5),
    h: String(Math.floor((ms % 864e5) / 36e5)).padStart(2, '0'),
    m: String(Math.floor((ms % 36e5) / 6e4)).padStart(2, '0'),
    s: String(Math.floor((ms % 6e4) / 1e3)).padStart(2, '0'),
  };
  for (const b of $('heroClock').querySelectorAll('b')) b.textContent = parts[b.dataset.u];
}

function chipRow(container, counts, total, current, onPick) {
  container.replaceChildren();
  const keys = Object.keys(STORE_NAME).filter((k) => counts[k]);
  if (keys.length < 2) return;
  for (const key of ['all', ...keys]) {
    container.append(el('button', {
      type: 'button', class: 'chip' + (current === key ? ' on' : ''),
      on: { click: () => onPick(key) },
    }, [document.createTextNode(key === 'all' ? 'ทั้งหมด' : STORE_NAME[key]), el('span', { class: 'n', text: key === 'all' ? total : counts[key] })]));
  }
}

function renderGrid() {
  const counts = {};
  for (const g of S.games) counts[g.store] = (counts[g.store] || 0) + 1;
  if (storeFilter !== 'all' && !counts[storeFilter]) storeFilter = 'all';
  chipRow($('chips'), counts, S.games.length, storeFilter, (k) => { storeFilter = k; renderGrid(); });

  const hideDone = $('hideDone').checked;
  const list = S.games
    .filter((g) => storeFilter === 'all' || g.store === storeFilter)
    .filter((g) => !hideDone || !DONE.has(statusOf(g.id).status))
    .sort((a, b) => {
      const da = DONE.has(statusOf(a.id).status), db = DONE.has(statusOf(b.id).status);
      if (da !== db) return da - db;
      const ea = a.endDate ? Date.parse(a.endDate) : Infinity, eb = b.endDate ? Date.parse(b.endDate) : Infinity;
      return ea - eb;
    });

  const grid = $('grid');
  grid.replaceChildren();
  $('emptyNow').hidden = S.games.length > 0;

  list.forEach((g, i) => {
    const st = statusOf(g.id);
    const done = DONE.has(st.status);
    const img = safeUrl(g.cover || g.image);
    const cover = el('div', { class: 'cover' }, [
      img ? el('img', { src: img, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : el('div', { class: 'noimg', text: '🎮' }),
      el('span', { class: 'badge ' + g.store, text: g.store === 'other' && g.shop ? g.shop : STORE_NAME[g.store] }),
      g.endDate ? el('span', { class: 'timer', 'data-end': g.endDate }) : null,
      done ? el('div', { class: 'done-veil' }, [el('span', { text: st.status === 'owned' ? 'มีในคลัง' : 'เก็บแล้ว ✓' })]) : null,
    ]);
    const rv = reviewInfo(g);
    const loginOut = S.logins && S.logins[g.store] && S.logins[g.store].state === 'out';
    const dlcText = g.kind === 'dlc' && !done
      ? `DLC${g.baseGame ? ' ของ ' + g.baseGame : ''} — ต้องมีเกมหลัก · เปิดหน้าร้านแล้วกดรับเอง` : '';
    const stateText = dlcText || st.detail || STATUS_TEXT[st.status] ||
      (!canClaim(g) ? 'กดเปิดหน้าร้านแล้วรับเอง'
        : rv && !rv.pass ? `ไม่รับอัตโนมัติ: รีวิว ${rv.pct == null ? 'ยังไม่มี' : rv.pct + '%'} ต่ำกว่า ${rv.min}%`
        : loginOut ? `ล็อกอิน ${STORE_NAME[g.store]} ก่อน แล้วจะรับให้`
        : 'พร้อมรับ');
    const card = el('article', {
      class: ['card', done ? 'done' : '', st.status === 'claiming' ? 'claiming' : '', seenCards.has(g.id) ? 'noanim' : ''].join(' ').trim(),
      style: seenCards.has(g.id) ? 'animation:none' : `animation-delay:${Math.min(i, 12) * 35}ms`,
      title: g.instructions || null,
    }, [
      cover,
      el('div', { class: 'body' }, [
        el('div', { class: 'title', text: g.title }),
        el('div', { class: 'price' }, [
          g.worth ? el('s', { text: g.worth }) : null,
          el('b', { text: 'ฟรี' }),
          rv ? el('span', {
            class: 'review ' + (rv.pct == null ? '' : rv.pass ? 'good' : 'bad'),
            title: rv.pct == null ? 'ยังไม่มีรีวิวพอ' : `รีวิวบวก ${rv.pct}% จาก ${rv.count.toLocaleString()} รีวิว`,
            text: rv.pct == null ? '👍 —' : `👍 ${rv.pct}%`,
          }) : null,
        ]),
        el('div', { class: 'state ' + (st.status || '') }, [el('span', { class: 'dot' }), el('span', { class: 'txt', text: stateText, title: stateText })]),
        el('div', { class: 'actions' }, actionButtons(g, false)),
      ]),
    ]);
    seenCards.add(g.id);
    grid.append(card);
  });
  tickTimers();
}

function tickTimers() {
  for (const t of document.querySelectorAll('.timer[data-end]')) {
    const ms = left(t.dataset.end);
    if (ms == null) continue;
    t.textContent = '⏳ ' + shortLeft(ms);
    t.classList.toggle('soon', ms < 864e5);
  }
}

function renderLibrary() {
  const q = $('search').value.trim().toLowerCase();
  const counts = {};
  for (const h of S.history) counts[h.store] = (counts[h.store] || 0) + 1;
  if (libFilter !== 'all' && !counts[libFilter]) libFilter = 'all';
  chipRow($('libChips'), counts, S.history.length, libFilter, (k) => { libFilter = k; renderLibrary(); });

  const items = S.history.filter((h) =>
    (libFilter === 'all' || h.store === libFilter) && (!q || h.title.toLowerCase().includes(q))
  );
  $('emptyLib').hidden = S.history.length > 0;
  $('lib').replaceChildren(...items.map((h) => {
    const img = safeUrl(h.image);
    return el('div', { class: 'row' }, [
      img ? el('img', { src: img, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : el('div', { class: 'ph' }),
      el('div', {}, [
        el('div', { class: 't', text: h.title, title: h.title }),
        el('div', { class: 's', text: [
          h.store === 'other' && h.shop ? h.shop : STORE_NAME[h.store],
          h.status === 'owned' ? 'มีอยู่แล้ว' : 'เก็บเมื่อ ' + fmtDate(h.at),
          h.worth ? 'มูลค่า ' + h.worth : '',
        ].filter(Boolean).join(' · ') }),
      ]),
      safeUrl(h.url) ? el('a', { href: h.url, target: '_blank', rel: 'noopener noreferrer', text: 'เปิด' }) : null,
    ]);
  }));
}

function renderLog() {
  $('log').replaceChildren(...S.log.slice(0, 100).map((l) =>
    el('li', {}, [el('time', { text: fmtDate(l.at) }), el('span', { text: l.text })])
  ));
}

function announce() {
  if (prevStatuses) {
    for (const [id, st] of Object.entries(S.statuses)) {
      const before = prevStatuses[id] && prevStatuses[id].status;
      if (before === st.status) continue;
      const g = S.games.find((x) => x.id === id);
      const name = g ? g.title : id;
      if (st.status === 'claimed') { toast('🎉 รับสำเร็จ!', name); confetti(); }
      else if (st.status === 'needs-user') toast('ต้องให้คุณช่วย', `${name} — ${st.detail || ''}`, true);
      else if (st.status === 'failed' || st.status === 'timeout') toast('รับไม่สำเร็จ', `${name} — ${st.detail || ''}`, true);
    }
  }
  prevStatuses = JSON.parse(JSON.stringify(S.statuses || {}));
}

let pending = null;
async function refresh() {
  // รวมการอัปเดตที่มาติดๆ กันให้วาดครั้งเดียว
  if (pending) return pending;
  pending = (async () => {
    await new Promise((r) => setTimeout(r, 60));
    S = await send({ type: 'get-state' });
    announce();
    renderHeader();
    renderLogins();
    renderMore();
    renderHero();
    renderGrid();
    renderLibrary();
    renderLog();
  })().finally(() => { pending = null; });
  return pending;
}

/* ---------------- tabs & events ---------------- */

function showTab(name) {
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('on', b.dataset.tab === name);
  for (const p of document.querySelectorAll('.panel')) p.hidden = p.id !== 'tab-' + name;
  if (location.hash !== '#' + name) history.replaceState(null, '', '#' + name);
}
for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => showTab(b.dataset.tab));
showTab(['now', 'library', 'log'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'now');

$('check').addEventListener('click', () => send({ type: 'check-now' }));
$('claimAll').addEventListener('click', () => send({ type: 'claim-all' }));
$('clearLog').addEventListener('click', () => send({ type: 'clear-log' }));
$('hideDone').addEventListener('change', renderGrid);
$('search').addEventListener('input', renderLibrary);

browser.runtime.onMessage.addListener((m) => {
  if (m && m.type === 'state-changed') refresh();
});

setInterval(() => { tickHero(); tickTimers(); }, 1000);

$('recheckLogins').addEventListener('click', () => send({ type: 'check-logins' }));

refresh().then(() => {
  if (!S.lastCheck) send({ type: 'check-now' });
  else send({ type: 'check-logins' });
});
