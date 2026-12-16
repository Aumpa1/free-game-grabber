import type { Game } from '../../shared/types';

const EPIC_API =
  'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=TH&allowCountries=TH';

interface EpicOffer { startDate?: string; endDate?: string; discountSetting?: { discountPercentage?: number } }
interface EpicElement {
  title?: string;
  offerType?: string;
  productSlug?: string | null;
  urlSlug?: string;
  keyImages?: { type: string; url: string }[];
  catalogNs?: { mappings?: { pageSlug?: string; pageType?: string }[] | null };
  offerMappings?: { pageSlug?: string }[] | null;
  price?: { totalPrice?: { discountPrice?: number; fmtPrice?: { originalPrice?: string } } };
  promotions?: { promotionalOffers?: { promotionalOffers?: EpicOffer[] }[] } | null;
}

/** แปลงผลจาก API ของ Epic เป็นรายการเกมที่แจกฟรีอยู่ตอนนี้ */
export function parseEpic(json: unknown, now = Date.now()): Game[] {
  const elements: EpicElement[] =
    (json as { data?: { Catalog?: { searchStore?: { elements?: EpicElement[] } } } })?.data?.Catalog?.searchStore
      ?.elements ?? [];
  const out: Game[] = [];
  for (const e of elements) {
    const offers = (e.promotions?.promotionalOffers ?? []).flatMap((p) => p.promotionalOffers ?? []);
    const active = offers.find(
      (o) =>
        Date.parse(o.startDate ?? '') <= now &&
        now < Date.parse(o.endDate ?? '') &&
        o.discountSetting?.discountPercentage === 0,
    );
    if (!active) continue;
    const price = e.price?.totalPrice;
    if (!price || price.discountPrice !== 0) continue;

    const mappings = e.catalogNs?.mappings ?? [];
    const home = mappings.find((m) => m.pageType === 'productHome') ?? mappings[0];
    const rawSlug = home?.pageSlug || e.offerMappings?.[0]?.pageSlug || e.productSlug || e.urlSlug;
    if (!rawSlug) continue;
    const slug = String(rawSlug).replace(/\/home$/, '');
    const kind = e.offerType === 'BUNDLE' ? 'bundles' : 'p';

    const pick = (...types: string[]) => {
      for (const t of types) {
        const k = e.keyImages?.find((x) => x.type === t);
        if (k) return k.url;
      }
      return '';
    };
    const orig = price.fmtPrice?.originalPrice;
    out.push({
      id: `epic:${kind}/${slug}`,
      store: 'epic',
      source: 'epic',
      title: e.title ?? slug,
      url: `https://store.epicgames.com/en-US/${kind}/${encodeURIComponent(slug)}`,
      image: pick('Thumbnail', 'OfferImageWide', 'DieselStoreFrontWide'),
      cover: pick('OfferImageWide', 'DieselStoreFrontWide', 'Thumbnail'),
      worth: orig && orig !== '0' ? orig : '',
      endDate: active.endDate ?? null,
    });
  }
  return out;
}

export async function fetchEpic(): Promise<Game[]> {
  const res = await fetch(EPIC_API, { credentials: 'omit', cache: 'no-store' });
  if (!res.ok) throw new Error('Epic API HTTP ' + res.status);
  return parseEpic(await res.json());
}
