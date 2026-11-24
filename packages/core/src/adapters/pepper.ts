import * as cheerio from 'cheerio';
import { HttpError } from '../http';
import { parsePrice } from '../price';
import type { OfferCheck, RawOffer, SourceAdapter } from '../types';

/**
 * Pepper.pl RSS. Each item is a community-posted deal:
 *   <title>215° - Volkswagen Tiguan ... za 119 900 zł</title>
 *   <pepper:merchant name="OTOMOTO" price="119 900zł"/>
 * The temperature (votes) is the main quality signal; the link points to the Pepper thread.
 */
export function parsePepperRss(xml: string): RawOffer[] {
  const $ = cheerio.load(xml, { xml: true });
  const offers: RawOffer[] = [];

  $('item').each((_, el) => {
    const item = $(el);
    const rawTitle = item.children('title').text().trim();
    const merchant = item.children('pepper\\:merchant');
    const price = parsePrice(merchant.attr('price'));
    const url = item.children('link').text().trim();
    // Freebies and coupons without a price are skipped: there is nothing to compare.
    if (!url || price == null) return;

    const tempMatch = rawTitle.match(/^(-?\d+)°\s*-\s*/);
    const shopName = merchant.attr('name')?.trim() || 'Pepper.pl';
    const posted = new Date(item.children('pubDate').text().trim());

    offers.push({
      url,
      shopName,
      shopDomain: 'pepper.pl',
      title: tempMatch ? rawTitle.slice(tempMatch[0].length) : rawTitle,
      price,
      currency: 'PLN',
      temperature: tempMatch ? Number(tempMatch[1]) : undefined,
      category: item.children('category').text().trim() || undefined,
      image: item.children('media\\:content').attr('url'),
      postedAt: Number.isNaN(posted.getTime()) ? undefined : posted,
    });
  });

  return offers;
}

/**
 * A thread page tells what the RSS does not: whether the deal still runs (the thread's own
 * container gets thread--expired, and RSS feeds keep listing expired threads) and the temperature,
 * which only the "gorące" feed puts in titles. Related threads lower on the page are ignored.
 */
export function parsePepperThread(html: string): OfferCheck {
  const start = html.search(/<div id="thread_details_\d+"/);
  if (start < 0) return { status: 'unknown' };
  const own = html.slice(start, start + 20_000);
  const classes = own.match(/^<div id="thread_details_\d+" class="([^"]*)"/)?.[1] ?? '';
  const temp = own.match(/class="cept-vote-temp[^"]*"[^>]*>\s*<span[^>]*>\s*(-?\d+)°/)?.[1];
  return {
    status: classes.split(/\s+/).includes('thread--expired') ? 'expired' : 'active',
    temperature: temp != null ? Number(temp) : undefined,
  };
}

export const pepper: SourceAdapter = {
  async fetch(source, http) {
    const urls = source.urls ?? [source.url ?? 'https://www.pepper.pl/rss/hot'];
    const all = (await Promise.all(urls.map(async (u) => parsePepperRss(await http.text(u, { accept: 'application/rss+xml,text/xml' }))))).flat();
    // The same thread can appear in several feeds (hot + nowe).
    return [...new Map(all.map((o) => [o.url, o])).values()];
  },
  async checkOffer(url, http) {
    try {
      return parsePepperThread(await http.text(url));
    } catch (err) {
      // A deleted thread is gone for good.
      if (err instanceof HttpError && (err.status === 404 || err.status === 410)) return { status: 'expired' };
      throw err;
    }
  },
};
