import type { RawOffer } from './types';

/** PC components: the main focus, also offered as one filter on the dashboard. */
export const PC_PARTS = [
  'Karty graficzne',
  'Procesory',
  'Płyty główne',
  'Pamięć RAM',
  'Dyski SSD i HDD',
  'Zasilacze',
  'Obudowy i chłodzenie',
] as const;

/** PC parts and what sits right next to them: the scope of push alerts and young-thread tracking. */
export const PC_FOCUS = [...PC_PARTS, 'Komputery PC', 'Monitory', 'Peryferia'] as const;

export const OUTSIDE = 'Poza elektroniką';

/** Fixed list shared by the keyword rules, the AI review and the dashboard filter. */
export const CATEGORIES = [
  ...PC_PARTS,
  'Laptopy',
  'Komputery PC',
  'Monitory',
  'Peryferia',
  'Sieć',
  'Smartfony, tablety i zegarki',
  'TV i audio',
  'Konsole i gry',
  'Inna elektronika',
  OUTSIDE,
] as const;

export type Category = (typeof CATEGORIES)[number];

// Polish letters are not \w, so word starts are matched with a lookbehind instead of \b.
const W = String.raw`(?<![\p{L}\p{N}])`;
const rule = (category: Category, pattern: string): [Category, RegExp] => [category, new RegExp(W + `(?:${pattern})`, 'iu')];

/**
 * Keyword rules. A title is matched against all of them and the match that starts earliest wins,
 * because the product type usually comes first: "Laptop ... RTX 4060" is a laptop and
 * "Zasilacz do komputera" a power supply. On a tie the rule listed first wins.
 */
const RULES: [Category, RegExp][] = [
  // Things that share words with electronics but are not ("gra planszowa", "wentylator stojący").
  rule(OUTSIDE, String.raw`gra planszow|gry planszow|planszówk|puzzle|klock|lego|wentylator (?:stojąc|podłogow|biurkow|kolumnow)|etui|szkło hartowane|folia ochronn`),
  rule(OUTSIDE, String.raw`pralk|lodówk|chłodziark|zamrażark|zmywark|odkurzacz|robot (?:sprzątając|kuchenn|planetarn|odkurzając)|ekspres|piekarnik|mikrofal|płyta (?:indukcyjn|gazow|ceramiczn)|okap|frytkownic|blender|czajnik|toster|mikser|suszark|szczoteczk|irygator|golark|maszynk|trymer|depilator|lokówk|prostownic|klimatyzator|oczyszczacz|nawilżacz|grzejnik|kosiark|wiertark|wkrętark|szlifierk|pilarka`),
  rule('Laptopy', String.raw`laptop|notebook|ultrabook|macbook|chromebook`),
  rule('Komputery PC', String.raw`komputer(?! ?pokładow)|desktop|mini ?pc|zestaw komputerow|pc (?:gaming|dla gracz)|mac (?:mini|studio|pro)|imac`),
  rule('Monitory', String.raw`monitor(?:y|a)?(?![\p{L}])`),
  rule('Karty graficzne', String.raw`kart[ay] graficzn|geforce|rtx ?\d{4}|gtx ?\d{3,4}|radeon|rx ?\d{4}(?:\s?xt)?(?![\p{L}\p{N}])|arc [ab]\d{3}`),
  rule('Procesory', String.raw`procesor|ryzen|threadripper|core ultra|intel core|core i[3579](?![\p{N}])|[ri][3579]-\d{3,5}|xeon|athlon|pentium|celeron`),
  rule('Płyty główne', String.raw`płyt[ay] główn|motherboard|[abhxz][3-9]\d0[a-z]?(?![\p{L}\p{N}])`),
  rule('Pamięć RAM', String.raw`pamięć ram|pamięci ram|ram ddr|ddr[345](?![\p{N}])|so-?dimm|ram(?![\p{L}])`),
  // A disk enclosure is a disk accessory, not a PC case.
  rule('Dyski SSD i HDD', String.raw`obudow\p{L}* (?:\p{L}+ ){0,2}(?:dysk|ssd|hdd|m\.2|nvme)|dysk|ssd|hdd|nvme|m\.2(?![\p{N}])`),
  rule('Zasilacze', String.raw`zasilacz|psu(?![\p{L}])`),
  rule('Obudowy i chłodzenie', String.raw`obudow|chłodzeni|cooler|wentylator|chłodnic|aio(?![\p{L}])|pasta termo|termopad`),
  rule('Peryferia', String.raw`klawiatur|mysz|podkładk|kamer[ay] internetow|webcam|drukark|skaner|pendrive|kart[ay] pamięci|micro ?sd|stacja dokując|hub usb|tablet graficzn|mikrofon|fotel gaming|biurko gaming|headset|słuchawki (?:\p{L}+ )?(?:gaming|dla gracz)|głośniki komputerow`),
  rule('Sieć', String.raw`router|mesh|access point|switch (?:sieciow|ethernet|poe|gigabit|\d+-?port)|karta sieciow|modem|wzmacniacz (?:sygnału|wi-?fi)|wi-?fi \d|nas(?![\p{L}])`),
  rule('Smartfony, tablety i zegarki', String.raw`smartfon|telefon|iphone|galaxy (?:[sazm]\d|z ?fold|z ?flip|tab|watch)|pixel \d|redmi|poco [fxm]\d|oneplus|motorola|tablet|ipad|smartwatch|zegarek|apple watch|opask[ai] sportow|smartband`),
  rule('TV i audio', String.raw`telewizor|tv(?![\p{L}])|soundbar|głośnik|słuchawk|earbuds|airpods|kino domowe|projektor|amplituner|wzmacniacz|gramofon|odtwarzacz`),
  rule('Konsole i gry', String.raw`konsol|ps5|ps4|playstation|xbox|nintendo|switch 2|steam deck|pad(?![\p{L}])|kontroler|gra(?![\p{L}])|gry(?![\p{L}])|dualsense`),
  rule('Inna elektronika', String.raw`aparat|obiektyw|dron|gopro|kamer|powerbank|ładowark|kabel|przewód|czytnik|kindle|e-?book reader|hulajnog[ai] elektryczn|smart home|żarówk[ai] smart|stacja zasilania`),
];

/** Shop or Pepper categories that settle it without looking at the title. */
const OUTSIDE_SOURCE =
  /moda|odzież|obuwie|podróż|spożyw|motoryz|ogród|majsterk|sport|zdrowie|uroda|^dom(?![\p{L}])|^dio |rodzin|dzieci|dzieck|kultura|książk|muzyka|zabawk|usług|finans|agd|kuchni|zwierz|kuwet|biuro|szkoln|narzędzi|supermarket|przyjęcia|irygator|szczoteczk|sprzątając|odkurzacz|uzdatniacz|ciśnieniow|sokowirówk|wagi|latarki/iu;
const ELECTRONIC_SOURCE = /elektronik|gaming|komputer|laptop|telefon|smartfon|rtv|gry|konsol|foto|audio|podzespo|monitor|sieci|tablet/iu;

/** Category from the title alone, or undefined when no rule matches. */
export function categoryFromTitle(title: string): Category | undefined {
  let best: { category: Category; at: number } | undefined;
  const found = new Set<Category>();
  for (const [category, re] of RULES) {
    const m = re.exec(title);
    if (!m) continue;
    found.add(category);
    if (!best || m.index < best.at) best = { category, at: m.index };
  }
  // A ready-made PC is often listed by its specs alone: "G4M3R R7-7800X3D/32GB/1TB/RTX 5060".
  const specs = found.has('Procesory') && found.has('Karty graficzne') && (found.has('Pamięć RAM') || found.has('Dyski SSD i HDD') || /\d\s?[GT]B/i.test(title));
  if (specs && best && (PC_PARTS as readonly Category[]).includes(best.category)) return 'Komputery PC';
  return best?.category;
}

/**
 * Electronics category for an offer, without AI. A known non-electronics category from the
 * source (Pepper "Moda", Komputronik "AGD - Odkurzacze") decides on its own. Then a shop category
 * that names the product type ("Laptopy", "Karty graficzne"), then the title, and as a last resort
 * what the shop sells (electronicsShop = x-kom, Morele...).
 */
export function classifyOffer(offer: Pick<RawOffer, 'title' | 'category'>, electronicsShop = false): Category {
  if (offer.category && OUTSIDE_SOURCE.test(offer.category)) return OUTSIDE;
  const fromTitle = (offer.category && categoryFromTitle(offer.category)) || categoryFromTitle(offer.title);
  if (fromTitle) return fromTitle;
  return electronicsShop || (offer.category && ELECTRONIC_SOURCE.test(offer.category)) ? 'Inna elektronika' : OUTSIDE;
}
