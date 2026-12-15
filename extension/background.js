/*
 * Free Game Grabber — background script
 *
 * สิ่งที่ไฟล์นี้ทำ:
 *  1. ดึงรายการเกมแจกฟรีจาก API สาธารณะของ Epic และหน้าค้นหาของ Steam (ไม่ส่งคุกกี้ไป)
 *  2. เปิดหน้าเกมในแท็บพื้นหลัง ให้ content script กดรับเกมด้วยบัญชีที่คุณล็อกอินไว้แล้ว
 *  3. เก็บสถานะไว้ใน storage.local ของเบราว์เซอร์เท่านั้น — ไม่มีการส่งข้อมูลไปเซิร์ฟเวอร์อื่น
 */
'use strict';

const EPIC_API =
  'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=TH&allowCountries=TH';
const STEAM_SEARCH =
  'https://store.steampowered.com/search/results/?maxprice=free&specials=1&infinite=1&count=50&l=english&cc=TH';
// GamerPower: API สาธารณะ (ฟรี ไม่ต้องสมัคร) รวมเกมแจกจากทุกร้าน — ใช้หาเกมจาก GOG, itch.io, IndieGala และร้านอื่น
const GP_API = 'https://www.gamerpower.com/api/giveaways?type=game';

// ร้านที่ส่วนเสริมกดรับให้ได้ ร้านอื่นจะแจ้งเตือน + เปิดลิงก์ให้กดเอง
const CLAIMABLE = new Set(['epic', 'steam', 'gog', 'itch', 'indiegala']);
// DLC ที่ต้องผ่านตะกร้า/ชำระเงิน (฿0) → ไม่กดให้อัตโนมัติ ให้ผู้ใช้กดเองที่หน้าร้าน
const canClaim = (g) => CLAIMABLE.has(g.store) && !g.manual;

// สิทธิ์ที่ขอเฉพาะตอนคุณเปิดใช้ร้านนั้น (Epic/Steam ได้ตั้งแต่ติดตั้ง)
// ต้องตรงกับ STORE_ORIGINS ใน popup/popup.js
const GP_ORIGINS = ['https://www.gamerpower.com/*'];
const STORE_ORIGINS = {
  gog: ['https://www.gog.com/*', 'https://menu.gog.com/*', 'https://login.gog.com/*'],
  itch: ['https://*.itch.io/*'],
  indiegala: ['https://freebies.indiegala.com/*', 'https://www.indiegala.com/*'],
  other: [],
};
const originsFor = (store) => [...(STORE_ORIGINS[store] || []), ...GP_ORIGINS];

async function hasStorePermission(store) {
  if (!(store in STORE_ORIGINS)) return true;
  return browser.permissions.contains({ origins: originsFor(store) });
}

/** ร้านที่เปิดใช้จริง = ติ๊กไว้ในตั้งค่า และได้รับสิทธิ์แล้ว */
async function activeStores(settings) {
  const out = {};
  for (const k of Object.keys(settings.stores)) {
    out[k] = !!settings.stores[k] && (await hasStorePermission(k));
  }
  return out;
}

// สคริปต์กดรับของ GOG / itch.io / IndieGala ลงทะเบียนเฉพาะร้านที่ได้รับสิทธิ์แล้ว
let genericScripts = null;
async function syncContentScripts() {
  if (genericScripts) {
    await genericScripts.unregister().catch(() => {});
    genericScripts = null;
  }
  const want = [
    ['https://www.gog.com/*', 'https://www.gog.com/*'],
    ['https://*.itch.io/*', 'https://*.itch.io/*'],
    ['https://freebies.indiegala.com/*', 'https://freebies.indiegala.com/*'],
  ];
  const matches = [];
  for (const [origin, match] of want) {
    if (await browser.permissions.contains({ origins: [origin] })) matches.push(match);
  }
  if (!matches.length) return;
  genericScripts = await browser.contentScripts.register({
    matches,
    js: [{ file: 'content/common.js' }, { file: 'content/generic.js' }],
    runAt: 'document_idle',
  });
}

/* ---------------- สถานะล็อกอิน ---------------- */
// เช็กแบบเดียวกับที่เว็บร้านเช็กเอง: ไม่อ่านรหัสผ่าน ไม่อ่านโทเค็น ดูแค่ว่า "ล็อกอินอยู่ไหม"
const LOGIN_URL = {
  epic: 'https://www.epicgames.com/id/login',
  steam: 'https://store.steampowered.com/login/',
  gog: 'https://www.gog.com/',
  itch: 'https://itch.io/login',
  indiegala: 'https://www.indiegala.com/login',
};

const LOGIN_CHECK = {
  async epic() {
    const r = await fetch('https://www.epicgames.com/account/personal', { credentials: 'include', cache: 'no-store' });
    if (/\/id\/login/.test(r.url)) return 'out';
    if (r.ok && /\/account\//.test(r.url)) return 'in';
    return 'unknown';
  },
  async steam() {
    // หน้าบัญชีจะพาไปหน้า login ถ้ายังไม่ได้ล็อกอิน
    const r = await fetch('https://store.steampowered.com/account/', { credentials: 'include', cache: 'no-store' });
    if (/\/login/.test(r.url)) return 'out';
    return r.ok && /\/account/.test(r.url) ? 'in' : 'unknown';
  },
  async gog() {
    const r = await fetch('https://menu.gog.com/v1/account/basic', { credentials: 'include', cache: 'no-store' });
    const j = await r.json();
    return j && j.isLoggedIn === true ? 'in' : j && j.isLoggedIn === false ? 'out' : 'unknown';
  },
  async itch() {
    const r = await fetch('https://itch.io/my-feed', { credentials: 'include', cache: 'no-store' });
    if (r.url.includes('/login')) return 'out';
    return r.ok ? 'in' : 'unknown';
  },
  async indiegala() {
    const r = await fetch('https://www.indiegala.com/library', { credentials: 'include', cache: 'no-store' });
    if (/\/login/.test(r.url)) return 'out';
    return r.ok ? 'in' : 'unknown';
  },
};

const OBSERVED_TRUST_MS = 24 * 60 * 60 * 1000;

async function setLogin(store, state, how) {
  const { logins = {} } = await browser.storage.local.get('logins');
  const prev = logins[store];
  // ผลจากการเช็กที่ไม่ชัด ("unknown") ไม่ทับผลที่รู้แน่
  if (state === 'unknown' && prev && prev.state !== 'unknown') return;
  // สิ่งที่เห็นจากหน้าเว็บจริง (how = 'page' / 'claim') เชื่อถือได้มากกว่าการเช็กเบื้องหลัง
  // เพราะการกันการติดตามของเบราว์เซอร์อาจไม่ส่งคุกกี้ไปกับการเช็กเบื้องหลัง
  if (how === 'check' && prev && prev.how !== 'check' && Date.now() - prev.at < OBSERVED_TRUST_MS) return;
  logins[store] = { state, at: Date.now(), how };
  await browser.storage.local.set({ logins });
  notifyPopup();
}

let lastLoginCheck = 0;
async function checkLogins(force) {
  if (!force && Date.now() - lastLoginCheck < 2 * 60 * 1000) return;
  lastLoginCheck = Date.now();
  const active = await activeStores(await getSettings());
  await Promise.all(Object.keys(LOGIN_CHECK).filter((k) => active[k]).map(async (k) => {
    let state = 'unknown';
    try {
      state = await Promise.race([
        LOGIN_CHECK[k](),
        new Promise((r) => setTimeout(() => r('unknown'), 15000)),
      ]);
    } catch (_) { /* ignore */ }
    await setLogin(k, state, 'check');
  }));
}

/** "Mostly Positive<br>75% of the 666 user reviews…" → { pct: 75, count: 666 } */
function parseSteamReview(tooltip) {
  const m = String(tooltip || '').match(/(\d+)%\s+of the\s+([\d,]+)\s+user review/i);
  return m ? { pct: Number(m[1]), count: Number(m[2].replace(/,/g, '')) } : null;
}

/** เกม Steam ผ่านเกณฑ์รีวิวขั้นต่ำไหม (0 = ไม่กรอง) */
function passesReview(g, settings) {
  const min = Number(settings.steamMinReview) || 0;
  if (g.store !== 'steam' || !min) return true;
  return typeof g.reviewPct === 'number' && g.reviewPct >= min;
}

const CLAIM_TIMEOUT_MS = 3 * 60 * 1000;      // ให้เวลากดรับเกมละไม่เกิน 3 นาที
const RETRY_AFTER_MS = 12 * 60 * 60 * 1000;  // เกมที่รับไม่สำเร็จ ลองอัตโนมัติใหม่หลัง 12 ชม.
const LOG_MAX = 80;

const DEFAULT_SETTINGS = {
  autoCheck: true,
  autoClaim: true,
  intervalHours: 6,
  notify: true,
  includeNonPC: false, // มือถือ / VR / คอนโซล
  includeDLC: false,   // DLC / ไอเทมเสริม (ต้องมีเกมหลักก่อน)
  steamMinReview: 0,   // 0 = ไม่กรอง, เช่น 80 = ข้ามเกม Steam ที่รีวิวบวกต่ำกว่า 80%
  stores: { epic: true, steam: true, gog: true, itch: true, indiegala: true, other: true },
};

const DONE = new Set(['claimed', 'owned']);

/* ---------------- storage helpers ---------------- */

async function getSettings() {
  const { settings } = await browser.storage.local.get('settings');
  return {
    ...DEFAULT_SETTINGS,
    ...(settings || {}),
    stores: { ...DEFAULT_SETTINGS.stores, ...((settings && settings.stores) || {}) },
  };
}

async function getStatuses() {
  const { statuses } = await browser.storage.local.get('statuses');
  return statuses || {};
}

async function setStatus(id, status, detail) {
  const statuses = await getStatuses();
  statuses[id] = { status, detail: detail || '', at: Date.now() };
  await browser.storage.local.set({ statuses });
  if (DONE.has(status)) await addHistory(id, status);
  notifyPopup();
}

/** ประวัติเกมที่เก็บได้ — อยู่ในเครื่องคุณเท่านั้น */
async function addHistory(id, status) {
  const { games = [], history = [] } = await browser.storage.local.get(['games', 'history']);
  if (history.some((h) => h.id === id)) return;
  const g = games.find((x) => x.id === id);
  if (!g) return;
  history.unshift({
    id, status, at: Date.now(),
    title: g.title, store: g.store, shop: g.shop || '', url: g.url,
    image: g.cover || g.image || '', worth: g.worth || '',
  });
  await browser.storage.local.set({ history: history.slice(0, 2000) });
}

async function addLog(text) {
  const { log } = await browser.storage.local.get('log');
  const next = [{ at: Date.now(), text }, ...(log || [])].slice(0, LOG_MAX);
  await browser.storage.local.set({ log: next });
  notifyPopup();
}

function notifyPopup() {
  browser.runtime.sendMessage({ type: 'state-changed' }).catch(() => {});
}

async function notify(title, message) {
  const s = await getSettings();
  if (!s.notify) return;
  browser.notifications
    .create({
      type: 'basic',
      iconUrl: browser.runtime.getURL('icons/icon-96.png'),
      title,
      message,
    })
    .catch(() => {});
}

/* ---------------- fetching free games ---------------- */

async function fetchEpic() {
  const res = await fetch(EPIC_API, { credentials: 'omit', cache: 'no-store' });
  if (!res.ok) throw new Error('Epic API HTTP ' + res.status);
  const json = await res.json();
  const elements = (json && json.data && json.data.Catalog && json.data.Catalog.searchStore &&
    json.data.Catalog.searchStore.elements) || [];
  const now = Date.now();
  const out = [];

  for (const e of elements) {
    const promos = (e.promotions && e.promotions.promotionalOffers) || [];
    const offers = promos.flatMap((p) => p.promotionalOffers || []);
    const active = offers.find(
      (o) =>
        Date.parse(o.startDate) <= now &&
        now < Date.parse(o.endDate) &&
        o.discountSetting &&
        o.discountSetting.discountPercentage === 0
    );
    if (!active) continue;
    const price = e.price && e.price.totalPrice;
    if (!price || price.discountPrice !== 0) continue;

    const mappings = (e.catalogNs && e.catalogNs.mappings) || [];
    const home = mappings.find((m) => m.pageType === 'productHome') || mappings[0];
    let slug =
      (home && home.pageSlug) ||
      (e.offerMappings && e.offerMappings[0] && e.offerMappings[0].pageSlug) ||
      e.productSlug ||
      e.urlSlug;
    if (!slug) continue;
    slug = String(slug).replace(/\/home$/, '');
    const kind = e.offerType === 'BUNDLE' ? 'bundles' : 'p';

    const pick = (...types) => {
      for (const t of types) {
        const k = (e.keyImages || []).find((x) => x.type === t);
        if (k) return k.url;
      }
      return '';
    };
    const fmt = price.fmtPrice || {};
    out.push({
      id: `epic:${kind}/${slug}`,
      store: 'epic',
      title: e.title,
      url: `https://store.epicgames.com/en-US/${kind}/${encodeURIComponent(slug)}`,
      image: pick('Thumbnail', 'OfferImageWide', 'DieselStoreFrontWide'),
      cover: pick('OfferImageWide', 'DieselStoreFrontWide', 'Thumbnail'),
      worth: fmt.originalPrice && fmt.originalPrice !== '0' ? fmt.originalPrice : '',
      endDate: active.endDate,
    });
  }
  return out;
}

async function fetchSteam() {
  const res = await fetch(STEAM_SEARCH, { credentials: 'omit', cache: 'no-store' });
  if (!res.ok) throw new Error('Steam search HTTP ' + res.status);
  const json = await res.json();
  // แปลง HTML เป็น DOM แบบ inert (ไม่รันสคริปต์ ไม่โหลดรูป) เพื่ออ่านข้อมูลเท่านั้น
  const doc = new DOMParser().parseFromString(json.results_html || '', 'text/html');
  const out = [];
  for (const a of doc.querySelectorAll('a.search_result_row')) {
    const appid = a.getAttribute('data-ds-appid');
    if (!appid || !/^\d+$/.test(appid)) continue;
    const discountAttr = a.querySelector('[data-discount]');
    const pct = a.querySelector('.discount_pct');
    const is100 =
      (discountAttr && discountAttr.getAttribute('data-discount') === '100') ||
      (pct && pct.textContent.trim() === '-100%');
    if (!is100) continue;
    const titleEl = a.querySelector('.title');
    const imgEl = a.querySelector('img');
    const orig = a.querySelector('.discount_original_price');
    const reviewEl = a.querySelector('.search_review_summary');
    const review = parseSteamReview(reviewEl && reviewEl.getAttribute('data-tooltip-html'));
    out.push({
      reviewPct: review ? review.pct : null,
      reviewCount: review ? review.count : 0,
      id: 'steam:' + appid,
      store: 'steam',
      title: titleEl ? titleEl.textContent.trim() : 'Steam app ' + appid,
      url: `https://store.steampowered.com/app/${appid}/`,
      image: imgEl ? imgEl.getAttribute('src') || '' : '',
      cover: `https://cdn.akamai.steamstatic.com/steam/apps/${appid}/header.jpg`,
      worth: orig ? orig.textContent.trim() : '',
      endDate: null,
    });
  }
  await Promise.all(out.map(addSteamDetails));
  return out;
}

// ข้อมูลจาก appdetails ไม่ค่อยเปลี่ยน → จำไว้ในหน่วยความจำ
const steamDetailsCache = new Map();

/** ถาม Steam ว่าเป็นเกมหรือ DLC + รูปปกที่ถูกต้อง (URL รูปของ DLC ใหม่ๆ เดาเอาไม่ได้) */
async function addSteamDetails(g) {
  const appid = g.id.slice('steam:'.length);
  let d = steamDetailsCache.get(appid);
  if (!d) {
    try {
      const r = await fetch(`https://store.steampowered.com/api/appdetails?appids=${appid}&filters=basic&cc=TH&l=english`,
        { credentials: 'omit', cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      const data = j && j[appid] && j[appid].success ? j[appid].data : null;
      if (!data) return;
      d = {
        type: String(data.type || ''),
        baseGame: data.fullgame && data.fullgame.name ? String(data.fullgame.name) : '',
        header: /^https:\/\/[a-z0-9.-]+\.steamstatic\.com\//.test(data.header_image || '') ? data.header_image : '',
      };
      steamDetailsCache.set(appid, d);
    } catch (_) { return; }
  }
  if (d.header) g.cover = d.header;
  if (d.type === 'dlc') {
    g.kind = 'dlc';
    g.baseGame = d.baseGame;
    // DLC ลด 100% ของ Steam ส่วนใหญ่ต้องผ่านตะกร้า (฿0) ไม่ใช่ปุ่ม Add to Account → ให้กดเอง
    g.manual = true;
  }
}

/** แปลง URL ปลายทางเป็นร้านที่รู้จัก + key สำหรับกันรายการซ้ำ */
function classify(url) {
  let u;
  try { u = new URL(url); } catch (_) { return null; }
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

async function fetchGamerPower(settings) {
  const res = await fetch(GP_API, { credentials: 'omit', cache: 'no-store' });
  if (!res.ok) throw new Error('GamerPower HTTP ' + res.status);
  const list = await res.json();
  if (!Array.isArray(list)) return [];

  // จำ URL ปลายทางไว้ จะได้ไม่ต้องตามลิงก์ซ้ำทุกครั้ง
  const { gpResolved: cache = {} } = await browser.storage.local.get('gpResolved');
  const nextCache = {};
  const out = [];

  await Promise.all(list.map(async (g) => {
    if (g.status && g.status !== 'Active') return;
    const plats = String(g.platforms || '');
    const isPC = /\bPC\b|DRM-Free|Steam|Epic|GOG|Itch/i.test(plats);
    if (!isPC && !settings.includeNonPC) return;

    let final = cache[g.id];
    if (!final && /^https:\/\/www\.gamerpower\.com\//.test(g.open_giveaway_url || '')) {
      try {
        // ตามลิงก์ redirect แค่เพื่อรู้ว่าปลายทางคือร้านไหน (ไม่ส่งคุกกี้)
        const r = await fetch(g.open_giveaway_url, { credentials: 'omit' });
        if (r.url && !r.url.includes('gamerpower.com')) final = r.url;
      } catch (_) { /* ร้านที่ไม่มีสิทธิ์เข้าถึง → ใช้ลิงก์ของ GamerPower แทน */ }
    }
    if (final) nextCache[g.id] = final;

    const title = String(g.title || '')
      .replace(/\s*\([^)]*\)\s*(?:Key\s+)?Giveaway\s*$/i, '')
      .replace(/\s*Giveaway\s*$/i, '');
    const endTs = g.end_date && g.end_date !== 'N/A' ? Date.parse(String(g.end_date).replace(' ', 'T')) : NaN;
    const base = {
      title,
      image: g.thumbnail || '',
      cover: g.image || g.thumbnail || '',
      endDate: Number.isFinite(endTs) ? new Date(endTs).toISOString() : null,
      instructions: g.instructions || '',
      worth: g.worth && g.worth !== 'N/A' ? g.worth : '',
      source: 'gamerpower',
    };
    const c = final && classify(final);
    if (c) {
      out.push({ ...base, id: c.key, store: c.store, url: c.url });
    } else {
      const shop = (String(g.title).match(/\(([^)]+)\)\s*(?:Key\s+)?Giveaway/i) || [])[1] || plats;
      out.push({ ...base, id: 'gp:' + g.id, store: 'other', shop, url: final || g.open_giveaway_url });
    }
  }));

  await browser.storage.local.set({ gpResolved: nextCache });
  return out;
}

let checking = false;

async function checkGames({ manual = false } = {}) {
  if (checking) return;
  checking = true;
  notifyPopup();
  try {
    const settings = await getSettings();
    const active = await activeStores(settings);
    const hasGP = await browser.permissions.contains({ origins: GP_ORIGINS });
    checkLogins(manual);
    const fail = (name) => (e) => { addLog(`ดึงรายการ ${name} ไม่ได้: ${e.message}`); return []; };
    const [epic, steam, gp] = await Promise.all([
      active.epic ? fetchEpic().catch(fail('Epic')) : [],
      active.steam ? fetchSteam().catch(fail('Steam')) : [],
      hasGP ? fetchGamerPower(settings).catch(fail('GamerPower')) : [],
    ]);
    // แหล่งหลักมาก่อน แล้วเติมจาก GamerPower โดยกันรายการซ้ำ
    const byId = new Map();
    const merged = [];
    for (const g of [...epic, ...steam, ...gp]) {
      if (!active[g.store]) continue;
      const first = byId.get(g.id);
      if (first) {
        // รายการซ้ำ: เติมข้อมูลที่แหล่งแรกไม่มี (เช่น ราคาปกติ, ภาพปก, วิธีรับ)
        for (const k of ['worth', 'cover', 'image', 'instructions', 'endDate']) if (!first[k] && g[k]) first[k] = g[k];
        continue;
      }
      byId.set(g.id, g);
      merged.push(g);
    }
    // DLC ใช้ได้เฉพาะคนที่มีเกมหลัก → ซ่อนไว้ก่อน เว้นแต่ผู้ใช้เปิด "รวม DLC"
    const games = merged.filter((g) => settings.includeDLC || g.kind !== 'dlc');
    const hiddenDLC = merged.length - games.length;

    const { games: prevGames } = await browser.storage.local.get('games');
    const prevIds = new Set((prevGames || []).map((g) => g.id));
    await browser.storage.local.set({ games, hiddenDLC, lastCheck: Date.now() });

    const statuses = await getStatuses();
    const fresh = games.filter((g) => !prevIds.has(g.id) && !DONE.has((statuses[g.id] || {}).status));
    if (fresh.length) {
      notify('มีเกมฟรีใหม่ ' + fresh.length + ' เกม', fresh.map((g) => g.title).join(', '));
    }
    addLog(`ตรวจแล้ว: พบเกมฟรี ${games.length} เกม` + (manual ? ' (กดตรวจเอง)' : ''));

    if (settings.autoClaim) {
      const now = Date.now();
      const { logins = {} } = await browser.storage.local.get('logins');
      const skippedLogin = new Set();
      const todo = games.filter((g) => {
        if (!canClaim(g)) return false;
        if (!passesReview(g, settings)) return false;
        // หน้าเว็บจริงยืนยันว่ายังไม่ได้ล็อกอิน → ไม่ต้องเปิดแท็บให้เสียเวลา
        // (ผลจากการเช็กเบื้องหลังอย่างเดียวไม่พอ เพราะอาจผิดได้)
        const lg = logins[g.store];
        if (lg && lg.state === 'out' && lg.how !== 'check') { skippedLogin.add(g.store); return false; }
        const st = statuses[g.id];
        if (!st) return true;
        if (DONE.has(st.status)) return false;
        return now - st.at > RETRY_AFTER_MS;
      });
      if (todo.length) enqueue(todo);
      if (skippedLogin.size) {
        addLog('ข้ามการรับอัตโนมัติเพราะยังไม่ได้ล็อกอิน: ' + [...skippedLogin].join(', '));
      }
    }
    updateBadge();
  } finally {
    checking = false;
    notifyPopup();
  }
}

async function updateBadge() {
  const { games } = await browser.storage.local.get('games');
  const statuses = await getStatuses();
  const left = (games || []).filter((g) => !DONE.has((statuses[g.id] || {}).status)).length;
  browser.browserAction.setBadgeText({ text: left ? String(left) : '' });
  browser.browserAction.setBadgeBackgroundColor({ color: '#2b7a4b' });
}

/* ---------------- claim queue ---------------- */

const queue = [];
let running = false;
const pending = new Map();   // tabId -> { game, resolve, timer }
const tabGames = new Map();  // tabId -> game (ยังจำไว้หลังหมดเวลา เผื่อผู้ใช้แก้ captcha แล้วรับสำเร็จทีหลัง)

function enqueue(games) {
  for (const g of games) {
    if (!canClaim(g)) continue;
    if (!queue.some((q) => q.id === g.id) && ![...pending.values()].some((p) => p.game.id === g.id)) {
      queue.push(g);
    }
  }
  if (!running) runQueue();
}

async function runQueue() {
  running = true;
  notifyPopup();
  try {
    while (queue.length) {
      const game = queue.shift();
      await claimOne(game);
    }
  } finally {
    running = false;
    updateBadge();
    notifyPopup();
  }
}

function claimOne(game) {
  return new Promise(async (resolve) => {
    // ถ้ามีหน้าต่างเก่าของเกมนี้ค้างอยู่ (เช่น รอ captcha) ปิดก่อนแล้วเริ่มใหม่
    for (const [tid, g] of [...tabGames]) if (g.id === game.id && !pending.has(tid)) closeClaimWindow(tid);
    await setStatus(game.id, 'claiming', 'กำลังเปิดหน้าเกมเบื้องหลัง');
    addLog('เริ่มรับ: ' + game.title);
    let tab;
    try {
      // เปิดในหน้าต่างแยกที่ย่อไว้ — ไม่มีแท็บโผล่ในหน้าต่างที่คุณใช้อยู่ ดูความคืบหน้าได้จากแดชบอร์ด
      const win = await browser.windows.create({ url: game.url, state: 'minimized' });
      tab = win.tabs[0];
      claimWin.set(tab.id, win.id);
    } catch (e) {
      await setStatus(game.id, 'failed', 'เปิดหน้าเกมเบื้องหลังไม่ได้');
      return resolve();
    }
    const timer = setTimeout(
      () => finish(tab.id, { status: 'timeout', detail: 'หมดเวลา — กด “เปิดหน้าร้าน” เพื่อลองเอง' }),
      CLAIM_TIMEOUT_MS
    );
    pending.set(tab.id, { game, resolve, timer });
    tabGames.set(tab.id, game);
  });
}

// tabId → windowId ของหน้าต่างเบื้องหลังที่เปิดไว้กดรับ
const claimWin = new Map();

/** ปิดหน้าต่างเบื้องหลังของแท็บนี้ (ไม่แตะหน้าต่างอื่นของผู้ใช้) */
function closeClaimWindow(tabId) {
  const winId = claimWin.get(tabId);
  claimWin.delete(tabId);
  tabGames.delete(tabId);
  if (winId != null) browser.windows.remove(winId).catch(() => {});
}

/** แสดงหน้าที่ต้องให้ผู้ใช้ช่วย (captcha / ล็อกอิน) — เรียกเมื่อผู้ใช้กดจากแดชบอร์ดเท่านั้น */
async function showClaimTab(gameId) {
  for (const [tabId, g] of tabGames) {
    if (g.id !== gameId) continue;
    const winId = claimWin.get(tabId);
    if (winId != null) await browser.windows.update(winId, { state: 'normal', focused: true }).catch(() => {});
    await browser.tabs.update(tabId, { active: true }).catch(() => {});
    return true;
  }
  return false;
}

async function finish(tabId, result) {
  const p = pending.get(tabId);
  const game = p ? p.game : tabGames.get(tabId);
  if (!game) return;

  // ผลที่มาช้า (เช่น ผู้ใช้แก้ captcha เสร็จ) — อัปเดตเฉพาะกรณีสำเร็จ
  if (!p) {
    if (DONE.has(result.status)) {
      await setStatus(game.id, result.status, result.detail);
      addLog(`รับสำเร็จ (หลังผู้ใช้ช่วย): ${game.title}`);
      closeClaimWindow(tabId);
      updateBadge();
      if (result.status === 'claimed') notify('รับเกมฟรีแล้ว', game.title);
    }
    return;
  }

  pending.delete(tabId);
  clearTimeout(p.timer);
  await setStatus(game.id, result.status, result.detail);

  const label = {
    claimed: 'รับสำเร็จ',
    owned: 'มีในคลังอยู่แล้ว',
    'needs-user': 'ต้องให้คุณช่วย',
    failed: 'ไม่สำเร็จ',
    timeout: 'หมดเวลา',
    cancelled: 'ยกเลิก (ปิดแท็บ)',
  }[result.status] || result.status;
  addLog(`${label}: ${game.title}${result.detail ? ' — ' + result.detail : ''}`);

  // เรียนรู้สถานะล็อกอินจากผลการกดรับจริง (แม่นกว่าการเช็กล่วงหน้า)
  if (DONE.has(result.status)) setLogin(game.store, 'in', 'claim');
  else if (result.status === 'needs-user' && /ล็อกอิน|login/i.test(result.detail || '')) setLogin(game.store, 'out', 'claim');

  if (result.status === 'needs-user') {
    // ไม่เด้งหน้าต่างขึ้นมาเอง — ค้างไว้แบบย่อ ผู้ใช้กด "แก้ตรงนี้" ในแดชบอร์ดเมื่อพร้อม
    notify(label + ': ' + game.title, (result.detail || '') + ' · กดในแดชบอร์ดเพื่อเปิดดู');
  } else {
    closeClaimWindow(tabId);
    if (result.status === 'claimed') notify('รับเกมฟรีแล้ว', game.title);
    else if (result.status !== 'cancelled' && result.status !== 'owned') {
      notify(label + ': ' + game.title, result.detail || 'ลองกด “เปิดหน้าร้าน” ในแดชบอร์ดเพื่อดูเอง');
    }
  }
  p.resolve();
}

browser.tabs.onRemoved.addListener((tabId) => {
  if (pending.has(tabId)) finish(tabId, { status: 'cancelled' });
  tabGames.delete(tabId);
  claimWin.delete(tabId);
});

// ถ้า Epic พาไปหน้า login แปลว่ายังไม่ได้ล็อกอิน
browser.tabs.onUpdated.addListener((tabId, info) => {
  if (!info.url || !pending.has(tabId)) return;
  if (/^https:\/\/(www\.)?epicgames\.com\/id\/login/.test(info.url) ||
      /^https:\/\/store\.steampowered\.com\/login/.test(info.url) ||
      /^https:\/\/login\.gog\.com\//.test(info.url) ||
      /^https:\/\/itch\.io\/login/.test(info.url) ||
      /^https:\/\/(www\.)?indiegala\.com\/login/.test(info.url)) {
    finish(tabId, { status: 'needs-user', detail: 'ยังไม่ได้ล็อกอิน — ล็อกอินแล้วกดรับใหม่' });
  }
});

/* ---------------- messages ---------------- */

browser.runtime.onMessage.addListener((msg, sender) => {
  const tabId = sender.tab && sender.tab.id;
  switch (msg && msg.type) {
    case 'fgg-is-claim-tab':
      return Promise.resolve({ claim: tabId != null && tabGames.has(tabId) });
    case 'fgg-result':
      if (tabId != null) finish(tabId, { status: msg.status, detail: msg.detail });
      return;
    case 'fgg-login':
      // สคริปต์ในหน้าร้าน (เฉพาะแท็บที่ส่วนเสริมเปิด) รายงานว่าเห็นสถานะล็อกอินอะไร
      if (tabId != null && tabGames.has(tabId) && ['in', 'out'].includes(msg.state)) {
        setLogin(tabGames.get(tabId).store, msg.state, 'page');
      }
      return;
    case 'fgg-progress':
      if (tabId != null && pending.has(tabId)) {
        setStatus(pending.get(tabId).game.id, 'claiming', msg.detail);
      }
      return;

    // จาก popup
    case 'get-state':
      return (async () => {
        const data = await browser.storage.local.get(['games', 'hiddenDLC', 'lastCheck', 'log', 'history', 'logins']);
        const settings = await getSettings();
        return {
          games: data.games || [],
          hiddenDLC: data.hiddenDLC || 0,
          // เกมที่หน้าต่างเบื้องหลังยังรอให้ผู้ใช้ช่วย (captcha / ล็อกอิน)
          waiting: [...tabGames].filter(([tid]) => !pending.has(tid) && claimWin.has(tid)).map(([, g]) => g.id),
          history: data.history || [],
          logins: data.logins || {},
          active: await activeStores(settings),
          loginUrls: LOGIN_URL,
          lastCheck: data.lastCheck || 0,
          log: data.log || [],
          statuses: await getStatuses(),
          settings,
          checking,
          running,
          queued: queue.length,
        };
      })();
    case 'show-claim-tab':
      return showClaimTab(String(msg.id || ''));
    case 'check-now':
      checkGames({ manual: true });
      return Promise.resolve(true);
    case 'claim':
      return (async () => {
        const { games } = await browser.storage.local.get('games');
        const g = (games || []).find((x) => x.id === msg.id);
        if (g) enqueue([g]);
        return true;
      })();
    case 'claim-all':
      return (async () => {
        const { games } = await browser.storage.local.get('games');
        const statuses = await getStatuses();
        const settings = await getSettings();
        enqueue((games || []).filter((g) => !DONE.has((statuses[g.id] || {}).status) && passesReview(g, settings)));
        return true;
      })();
    case 'check-logins':
      return checkLogins(true).then(() => true);
    case 'disable-store':
      // ปิดร้าน = เลิกติ๊ก + คืนสิทธิ์ของร้านนั้นด้วย
      return (async () => {
        const current = await getSettings();
        current.stores[msg.store] = false;
        await browser.storage.local.set({ settings: current });
        const own = STORE_ORIGINS[msg.store] || [];
        if (own.length) await browser.permissions.remove({ origins: own }).catch(() => {});
        const stillNeedGP = Object.keys(STORE_ORIGINS).some((k) => k !== msg.store && current.stores[k]);
        if (!stillNeedGP) await browser.permissions.remove({ origins: GP_ORIGINS }).catch(() => {});
        await syncContentScripts();
        checkGames();
        return true;
      })();
    case 'mark-done':
      return setStatus(msg.id, 'claimed', 'ทำเครื่องหมายเอง').then(() => { updateBadge(); return true; });
    case 'reset-status':
      return (async () => {
        const statuses = await getStatuses();
        delete statuses[msg.id];
        await browser.storage.local.set({ statuses });
        updateBadge();
        notifyPopup();
        return true;
      })();
    case 'save-settings':
      return (async () => {
        const current = await getSettings();
        const next = { ...current, ...msg.settings, stores: { ...current.stores, ...(msg.settings.stores || {}) } };
        next.intervalHours = Math.min(24, Math.max(1, Number(next.intervalHours) || 6));
        await browser.storage.local.set({ settings: next });
        await scheduleAlarm();
        notifyPopup();
        // ตัวกรองที่มีผลกับรายการ → ดึงรายการใหม่ทันที
        if (!!current.includeDLC !== !!next.includeDLC || !!current.includeNonPC !== !!next.includeNonPC) checkGames();
        return true;
      })();
    case 'clear-log':
      return browser.storage.local.set({ log: [] }).then(() => { notifyPopup(); return true; });
  }
});

/* ---------------- schedule ---------------- */

async function scheduleAlarm() {
  const s = await getSettings();
  await browser.alarms.clear('check');
  if (s.autoCheck) {
    browser.alarms.create('check', { delayInMinutes: 1, periodInMinutes: s.intervalHours * 60 });
  }
}

browser.notifications.onClicked.addListener(() => {
  browser.tabs.create({ url: browser.runtime.getURL('dashboard/dashboard.html') });
});

browser.alarms.onAlarm.addListener((a) => {
  if (a.name === 'check') checkGames();
});

// ผู้ใช้กดอนุญาตสิทธิ์ของร้านใหม่ (จาก popup) → เปิดร้านนั้นให้และตรวจเกมทันที
browser.permissions.onAdded.addListener(async () => {
  const s = await getSettings();
  for (const k of Object.keys(STORE_ORIGINS)) {
    if (await hasStorePermission(k)) s.stores[k] = true;
  }
  await browser.storage.local.set({ settings: s });
  await syncContentScripts();
  checkGames({ manual: true });
});
browser.permissions.onRemoved.addListener(async () => {
  await syncContentScripts();
  notifyPopup();
});

browser.runtime.onInstalled.addListener(() => scheduleAlarm());
browser.runtime.onStartup.addListener(() => scheduleAlarm());
scheduleAlarm();
syncContentScripts();
updateBadge();
