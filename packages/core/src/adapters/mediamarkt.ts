import type { RawOffer, SourceAdapter } from '../types';
import { extractAssignedJson } from './embedded-json';

type Ref = { __ref: string };
type Apollo = Record<string, Record<string, any>>;

/**
 * MediaMarkt campaign pages (/pl/campaign/black-friday, ...) embed a normalized Apollo cache in
 * `window.__PRELOADED_STATE__`. Each product is split into features keyed by its id ("Media:pl:1498866"):
 *   CofrCoreFeature:<id>          name, EAN, url, category refs
 *   CofrPriceFeature:{"id":<id>…} price, strikePrice (type "LOP" = najniższa cena z 30 dni)
 *   CofrOnlineStatusFeature:<id>  availability
 *   CofrMediaAssetsFeature:<id>   main image
 */
export function parseMediaMarkt(html: string, origin: string, shopName: string): RawOffer[] {
  const apollo = extractAssignedJson<{ apolloState?: Apollo }>(html, '__PRELOADED_STATE__')?.apolloState;
  if (!apollo) return [];

  const prices = new Map<string, Record<string, any>>();
  for (const [key, value] of Object.entries(apollo)) {
    if (key.startsWith('CofrPriceFeature:') && value.id) prices.set(value.id, value);
  }

  const offers: RawOffer[] = [];
  for (const [key, core] of Object.entries(apollo)) {
    if (!key.startsWith('CofrCoreFeature:')) continue;
    const priceFeature = prices.get(core.id);
    const price = priceFeature?.promoPrice?.amount ?? priceFeature?.price?.amount;
    if (!core.urlRelative || !core.productName || typeof price !== 'number') continue;

    const strike = priceFeature!.strikePrice;
    const strikeAmount = strike?.shouldBeStruck ? strike.amount : undefined;
    const status = apollo[`CofrOnlineStatusFeature:${core.id}`];
    const seller = priceFeature!.marketplaceSeller?.name;
    const category = (core.breadcrumbs as Ref[] | undefined)?.[0]?.__ref;

    offers.push({
      url: new URL(core.urlRelative, origin).href,
      shopName,
      shopDomain: new URL(origin).hostname.replace(/^www\./, ''),
      title: seller ? `${core.productName} (sprzedawca: ${seller})` : core.productName,
      price,
      currency: priceFeature!.currency ?? 'PLN',
      // "LOP" is the Omnibus 30-day low; other strike types are a plain catalog price.
      omnibusLow30d: strike?.type === 'LOP' ? strikeAmount : undefined,
      regularPrice: strike?.type === 'LOP' ? undefined : strikeAmount,
      inStock: status ? status.isAvailableAndBuyable === true : undefined,
      image: apollo[`CofrMediaAssetsFeature:${core.id}`]?.productMainImage?.link,
      gtin: core.ean ?? undefined,
      category: (category && apollo[category]?.categoryName) || undefined,
    });
  }
  return offers;
}

export const mediaMarkt: SourceAdapter = {
  // The promo pages list every current promo, so a product missing from them has ended.
  complete: true,
  async fetch(source, http) {
    const offers: RawOffer[] = [];
    for (const url of source.urls ?? [source.url ?? 'https://mediamarkt.pl/pl/campaign/black-friday']) {
      offers.push(...parseMediaMarkt(await http.text(url), new URL(url).origin, source.name));
    }
    return [...new Map(offers.map((o) => [o.url, o])).values()];
  },
};
