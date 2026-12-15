'use strict';
// ใช้ textContent ทั้งหมด (ไม่ใช้ innerHTML) เพื่อกันโค้ดแปลกปลอมจากข้อมูลภายนอก

const $ = (id) => document.getElementById(id);
const send = (msg) => browser.runtime.sendMessage(msg);

const STATUS_TEXT = {
  claimed: 'รับแล้ว',
  owned: 'มีในคลัง',
  claiming: 'กำลังรับ…',
  'needs-user': 'ต้องให้คุณช่วย',
  failed: 'ไม่สำเร็จ',
  timeout: 'หมดเวลา',
  cancelled: 'ยกเลิก',
};

const STORE_NAME = {
  epic: 'Epic', steam: 'Steam', gog: 'GOG', itch: 'itch.io', indiegala: 'IndieGala', other: 'ร้านอื่น',
};
const CLAIMABLE = new Set(['epic', 'steam', 'gog', 'itch', 'indiegala']);
// DLC ที่ต้องผ่านตะกร้า/ชำระเงิน (฿0) → ไม่กดให้อัตโนมัติ ให้ผู้ใช้กดเองที่หน้าร้าน
const canClaim = (g) => CLAIMABLE.has(g.store) && !g.manual;
let filter = 'all';

function el(tag, props = {}, children = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v);
  }
  for (const c of children) if (c) e.append(c);
  return e;
}

function fmtTime(ts) {
  return new Date(ts).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' });
}

function safeImg(url) {
  return /^https:\/\//.test(url || '') ? url : '';
}

async function render() {
  const s = await send({ type: 'get-state' });

  $('meta').textContent =
    (s.checking ? 'กำลังตรวจ… · ' : '') +
    (s.running ? `กำลังรับเกม (เหลือในคิว ${s.queued}) · ` : '') +
    (s.lastCheck ? 'ตรวจล่าสุด ' + fmtTime(s.lastCheck) : 'ยังไม่เคยตรวจ');
  $('check').disabled = s.checking;

  const loggedOut = Object.entries(s.logins || {})
    .filter(([k, v]) => s.active[k] && v.state === 'out')
    .map(([k]) => STORE_NAME[k]);
  $('loginWarn').hidden = !loggedOut.length;
  $('loginWarn').textContent = loggedOut.length ? '⚠ ยังไม่ได้ล็อกอิน: ' + loggedOut.join(', ') + ' — ล็อกอินในเบราว์เซอร์ก่อน' : '';

  // ปุ่มกรองตามร้าน
  const counts = {};
  for (const g of s.games) counts[g.store] = (counts[g.store] || 0) + 1;
  if (filter !== 'all' && !counts[filter]) filter = 'all';
  const filters = $('filters');
  filters.replaceChildren();
  if (Object.keys(counts).length > 1) {
    for (const key of ['all', ...Object.keys(STORE_NAME).filter((k) => counts[k])]) {
      const label = key === 'all' ? `ทั้งหมด ${s.games.length}` : `${STORE_NAME[key]} ${counts[key]}`;
      const b = el('button', { type: 'button', class: filter === key ? 'on' : '', text: label });
      b.addEventListener('click', () => { filter = key; render(); });
      filters.append(b);
    }
  }

  const list = $('games');
  list.replaceChildren();
  $('empty').hidden = s.games.length > 0;

  for (const g of s.games) {
    if (filter !== 'all' && g.store !== filter) continue;
    const st = s.statuses[g.id] || {};
    const done = st.status === 'claimed' || st.status === 'owned';
    const claimable = canClaim(g);

    const titleLine = el('div', { class: 'title', title: g.instructions ? `${g.title}\n\n${g.instructions}` : g.title, text: g.title });
    const storeLabel = g.store === 'other' && g.shop ? g.shop : STORE_NAME[g.store] || g.store;
    const sub = el('div', { class: 'sub' }, [
      el('span', { class: 'store', text: storeLabel }),
      g.worth ? document.createTextNode(' · ปกติ ' + g.worth) : null,
      g.endDate ? document.createTextNode(' · ถึง ' + fmtTime(Date.parse(g.endDate))) : null,
      st.status ? el('span', { class: 'pill ' + st.status, text: STATUS_TEXT[st.status] || st.status }) : null,
    ]);
    const detailText = !done && (
      (g.kind === 'dlc' ? `DLC${g.baseGame ? ' ของ ' + g.baseGame : ''} — ต้องมีเกมหลัก · กด “เปิด” แล้วรับเอง` : '') ||
      st.detail || (!claimable ? 'กด “เปิด” แล้วรับเองที่หน้าร้าน' : ''));
    const detail = detailText ? el('div', { class: 'detail', title: detailText, text: detailText }) : null;

    const btns = el('div', { class: 'btns' });
    if (!done && (s.waiting || []).includes(g.id)) {
      const w = el('button', { type: 'button', class: 'small primary', text: 'ยืนยันเอง', title: 'เปิดหน้าที่รออยู่ (เช่น captcha)' });
      w.addEventListener('click', () => send({ type: 'show-claim-tab', id: g.id }));
      btns.append(w);
    } else if (!done && claimable) {
      const b = el('button', { type: 'button', class: 'small primary', text: 'รับ' });
      b.disabled = st.status === 'claiming';
      b.addEventListener('click', () => send({ type: 'claim', id: g.id }));
      btns.append(b);
    }
    if (!done && !claimable) {
      const m = el('button', { type: 'button', class: 'small', text: 'รับแล้ว', title: 'ทำเครื่องหมายว่ารับเกมนี้แล้ว' });
      m.addEventListener('click', () => send({ type: 'mark-done', id: g.id }));
      btns.append(m);
    }
    const open = el('button', { type: 'button', class: 'small', text: 'เปิด' });
    open.addEventListener('click', () => browser.tabs.create({ url: g.url }));
    btns.append(open);
    if (st.status && st.status !== 'claiming') {
      const r = el('button', { type: 'button', class: 'small', text: 'ล้างสถานะ', title: 'ให้ระบบลองรับเกมนี้ใหม่' });
      r.addEventListener('click', () => send({ type: 'reset-status', id: g.id }));
      btns.append(r);
    }

    const img = el('img', { alt: '' });
    const src = safeImg(g.image);
    if (src) img.src = src;

    list.append(el('li', { class: 'game' }, [img, el('div', {}, [titleLine, sub, detail]), btns]));
  }

  // settings
  const set = s.settings;
  $('autoCheck').checked = set.autoCheck;
  $('autoClaim').checked = set.autoClaim;
  $('notify').checked = set.notify;
  for (const k of STORE_KEYS) $(k).checked = !!s.active[k];
  $('includeNonPC').checked = !!set.includeNonPC;
  $('includeDLC').checked = !!set.includeDLC;
  $('steamMinReview').value = String(set.steamMinReview || 0);
  $('intervalHours').value = String(set.intervalHours);

  const log = $('log');
  log.replaceChildren(
    ...s.log.map((l) => el('li', {}, [el('time', { text: fmtTime(l.at) }), document.createTextNode(l.text)]))
  );
}

const STORE_KEYS = ['epic', 'steam', 'gog', 'itch', 'indiegala', 'other'];

// ร้านที่ต้องขอสิทธิ์ตอนเปิดใช้ — ต้องตรงกับ STORE_ORIGINS ใน background.js
const GP_ORIGINS = ['https://www.gamerpower.com/*'];
const STORE_ORIGINS = {
  gog: ['https://www.gog.com/*', 'https://menu.gog.com/*', 'https://login.gog.com/*'],
  itch: ['https://*.itch.io/*'],
  indiegala: ['https://freebies.indiegala.com/*', 'https://www.indiegala.com/*'],
  other: [],
};

function saveSettings() {
  send({
    type: 'save-settings',
    settings: {
      autoCheck: $('autoCheck').checked,
      autoClaim: $('autoClaim').checked,
      notify: $('notify').checked,
      includeNonPC: $('includeNonPC').checked,
      includeDLC: $('includeDLC').checked,
      intervalHours: Number($('intervalHours').value),
      steamMinReview: Number($('steamMinReview').value),
      stores: { epic: $('epic').checked, steam: $('steam').checked },
    },
  }).then(() => send({ type: 'check-now' })); // ตรวจใหม่ให้รายการตรงกับร้านที่เลือก
}

for (const id of ['autoCheck', 'autoClaim', 'notify', 'includeNonPC', 'includeDLC', 'intervalHours', 'steamMinReview', 'epic', 'steam']) {
  $(id).addEventListener('change', saveSettings);
}

// ร้านเสริม: ติ๊ก = Firefox ถามคุณก่อนว่าอนุญาตให้เข้าเว็บร้านนั้นไหม / เลิกติ๊ก = คืนสิทธิ์
for (const k of Object.keys(STORE_ORIGINS)) {
  $(k).addEventListener('change', (e) => {
    if (e.target.checked) {
      // ต้องเรียก request ทันทีในตัวจัดการคลิก (กฎของ Firefox)
      // หน้าต่างนี้อาจปิดเองตอน Firefox ถาม — background จะเปิดร้านให้เมื่อคุณกดอนุญาต
      browser.permissions.request({ origins: [...STORE_ORIGINS[k], ...GP_ORIGINS] })
        .then((ok) => { if (!ok) e.target.checked = false; })
        .catch(() => { e.target.checked = false; });
    } else {
      send({ type: 'disable-store', store: k });
    }
  });
}
$('openDash').addEventListener('click', () => {
  browser.tabs.create({ url: browser.runtime.getURL('dashboard/dashboard.html') });
  window.close();
});
$('check').addEventListener('click', () => send({ type: 'check-now' }));
$('claimAll').addEventListener('click', () => send({ type: 'claim-all' }));
$('clearLog').addEventListener('click', () => send({ type: 'clear-log' }));

browser.runtime.onMessage.addListener((m) => {
  if (m && m.type === 'state-changed') render();
});

render().then(async () => {
  // เปิดครั้งแรกยังไม่มีข้อมูล → ตรวจให้เลย
  const s = await send({ type: 'get-state' });
  if (!s.lastCheck) send({ type: 'check-now' });
});
