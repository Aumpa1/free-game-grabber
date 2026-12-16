// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { classify } from '../src/background/sources/classify';
import { parseEpic } from '../src/background/sources/epic';
import { cleanTitle, gpToGame, isPC } from '../src/background/sources/gamerpower';
import { mergeGames } from '../src/background/sources/merge';
import { applyDetails, parseAppDetails, parseSteamSearch } from '../src/background/sources/steam';
import { STORE_IDS } from '../src/shared/stores';
import type { Game } from '../src/shared/types';

const NOW = Date.parse('2026-12-16T12:00:00Z');
const allActive = Object.fromEntries(STORE_IDS.map((k) => [k, true])) as Record<(typeof STORE_IDS)[number], boolean>;

describe('Epic', () => {
  const offer = (start: string, end: string, pct = 0) => ({
    promotionalOffers: [{ promotionalOffers: [{ startDate: start, endDate: end, discountSetting: { discountPercentage: pct } }] }],
  });
  const el = (over: object) => ({
    title: 'Game',
    offerType: 'BASE_GAME',
    catalogNs: { mappings: [{ pageSlug: 'cool-game', pageType: 'productHome' }] },
    keyImages: [{ type: 'Thumbnail', url: 'https://cdn1.epicgames.com/t.jpg' }, { type: 'OfferImageWide', url: 'https://cdn1.epicgames.com/w.jpg' }],
    price: { totalPrice: { discountPrice: 0, fmtPrice: { originalPrice: 'THB 590.00' } } },
    promotions: offer('2026-12-10T16:00:00Z', '2026-12-17T16:00:00Z'),
    ...over,
  });
  const json = (...elements: object[]) => ({ data: { Catalog: { searchStore: { elements } } } });

  it('เอาเฉพาะเกมที่ฟรีอยู่ตอนนี้', () => {
    const games = parseEpic(
      json(
        el({}),
        el({ title: 'Upcoming', promotions: offer('2026-12-17T16:00:00Z', '2026-12-24T16:00:00Z') }),
        el({ title: 'Discount', promotions: offer('2026-12-10T16:00:00Z', '2026-12-17T16:00:00Z', 50) }),
        el({ title: 'Paid', price: { totalPrice: { discountPrice: 100 } } }),
      ),
      NOW,
    );
    expect(games.map((g) => g.title)).toEqual(['Game']);
    expect(games[0]).toMatchObject({
      id: 'epic:p/cool-game',
      url: 'https://store.epicgames.com/en-US/p/cool-game',
      cover: 'https://cdn1.epicgames.com/w.jpg',
      worth: 'THB 590.00',
    });
  });
  it('bundle ใช้ path /bundles/', () => {
    expect(parseEpic(json(el({ offerType: 'BUNDLE' })), NOW)[0]?.id).toBe('epic:bundles/cool-game');
  });
  it('ข้อมูลเสียไม่ทำให้พัง', () => {
    expect(parseEpic(null, NOW)).toEqual([]);
    expect(parseEpic({ data: {} }, NOW)).toEqual([]);
  });
});

describe('Steam', () => {
  it('อ่านผลค้นหา เอาเฉพาะลด 100%', () => {
    const html = `
      <a class="search_result_row" data-ds-appid="123">
        <img src="https://shared.steamstatic.com/a.jpg"><span class="title">Free One</span>
        <div class="discount_block" data-discount="100"><div class="discount_original_price">฿199.00</div></div>
        <span class="search_review_summary" data-tooltip-html="Very Positive&lt;br&gt;92% of the 1,234 user reviews"></span>
      </a>
      <a class="search_result_row" data-ds-appid="456"><span class="title">Half</span><div data-discount="50"></div></a>
      <a class="search_result_row" data-ds-appid="bad"><div data-discount="100"></div></a>`;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const games = parseSteamSearch(doc);
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({ id: 'steam:123', title: 'Free One', worth: '฿199.00', reviewPct: 92, reviewCount: 1234 });
  });
  it('appdetails: DLC → ต้องกดเอง', () => {
    const d = parseAppDetails(
      { '9': { success: true, data: { type: 'dlc', fullgame: { name: 'Base' }, header_image: 'https://shared.akamai.steamstatic.com/h.jpg' } } },
      '9',
    );
    expect(d).toEqual({ type: 'dlc', baseGame: 'Base', header: 'https://shared.akamai.steamstatic.com/h.jpg' });
    const g = applyDetails({ id: 'steam:9', store: 'steam', title: 'x', url: '' }, d!);
    expect(g).toMatchObject({ kind: 'dlc', manual: true, baseGame: 'Base' });
  });
  it('appdetails: รูปจากโดเมนแปลกไม่ใช้', () => {
    expect(parseAppDetails({ '1': { success: true, data: { type: 'game', header_image: 'https://evil.example/x.jpg' } } }, '1')?.header).toBe('');
    expect(parseAppDetails({ '1': { success: false } }, '1')).toBeNull();
  });
});

describe('จัดร้านจากลิงก์', () => {
  it.each([
    ['https://store.epicgames.com/th/p/some-game', 'epic', 'epic:p/some-game'],
    ['https://store.steampowered.com/app/440/TF2/', 'steam', 'steam:440'],
    ['https://dev.itch.io/cool', 'itch', 'itch:dev.itch.io/cool'],
    ['https://www.gog.com/en/game/abc', 'gog', 'gog:/en/game/abc'],
    ['https://freebies.indiegala.com/some-game', 'indiegala', 'indiegala:/some-game'],
  ])('%s', (url, store, key) => {
    expect(classify(url)).toMatchObject({ store, key });
  });
  it('ไม่รู้จัก / ไม่ใช่ https', () => {
    expect(classify('http://store.steampowered.com/app/1')).toBeNull();
    expect(classify('https://store.epicgames.com/en-US/mobile')).toBeNull();
    expect(classify('not a url')).toBeNull();
  });
});

describe('GamerPower', () => {
  it('ล้างชื่อ', () => {
    expect(cleanTitle('Cool Game (Steam) Giveaway')).toBe('Cool Game');
    expect(cleanTitle('Other (IndieGala) Key Giveaway')).toBe('Other');
  });
  it('แยกเกม PC', () => {
    expect(isPC('PC, Steam')).toBe(true);
    expect(isPC('Android')).toBe(false);
  });
  it('ใช้ลิงก์ปลายทางจับคู่ร้าน', () => {
    const gp = { id: 7, title: 'X (GOG) Giveaway', end_date: '2026-12-20 23:59:00', worth: '$9.99' };
    expect(gpToGame(gp, 'https://www.gog.com/en/game/x')).toMatchObject({ id: 'gog:/en/game/x', store: 'gog', title: 'X', worth: '$9.99' });
    expect(gpToGame({ ...gp, worth: 'N/A' }, undefined)).toMatchObject({ id: 'gp:7', store: 'other', shop: 'GOG', worth: '' });
  });
});

describe('รวมรายการ', () => {
  const g = (over: Partial<Game>): Game => ({ id: 'steam:1', store: 'steam', title: 't', url: '', ...over });
  it('ตัวซ้ำเติมข้อมูลที่ขาด แหล่งแรกเป็นหลัก', () => {
    const { games } = mergeGames([[g({ title: 'Steam name' })], [g({ title: 'GP name', worth: '$5', endDate: '2026-12-20' })]], allActive, false);
    expect(games).toEqual([expect.objectContaining({ title: 'Steam name', worth: '$5', endDate: '2026-12-20' })]);
  });
  it('ซ่อน DLC และร้านที่ปิด', () => {
    const lists = [[g({}), g({ id: 'steam:2', kind: 'dlc' }), g({ id: 'gog:/x', store: 'gog' })]];
    const r = mergeGames(lists, { ...allActive, gog: false }, false);
    expect(r.games.map((x) => x.id)).toEqual(['steam:1']);
    expect(r.hiddenDLC).toBe(1);
    expect(mergeGames(lists, allActive, true).games).toHaveLength(3);
  });
});
