import type { Category } from './category';

/** A single offer as seen by an adapter, before it touches the database. */
export interface RawOffer {
  /** Canonical URL; together with shopDomain it identifies the product. */
  url: string;
  shopName: string;
  shopDomain: string;
  title: string;
  price: number;
  currency: string;
  /** Strikethrough / "catalog" price shown by the shop. Not trusted on its own. */
  regularPrice?: number;
  /** "Najniższa cena z 30 dni" required by the Omnibus directive. */
  omnibusLow30d?: number;
  inStock?: boolean;
  image?: string;
  gtin?: string;
  category?: string;
  /** Pepper.pl temperature (community votes), when the offer comes from Pepper. */
  temperature?: number;
  /** When the offer was posted (Pepper thread pubDate); a feed can list threads days old. */
  postedAt?: Date;
  /** Flash promos (e.g. x-kom Gorący strzał) end at a known time. */
  endsAt?: Date;
  /** Electronics category, filled in by run() from src/category.ts. */
  segment?: Category;
}

export interface SourceConfig {
  id: string;
  name: string;
  adapter: string;
  /** Big shops vs small shops, used for dashboard filters. */
  tier: 'aggregator' | 'big' | 'small';
  enabled: boolean;
  /** Shop blocks datacenter IPs (GitHub Actions), so only the local scheduled task fetches it. */
  localOnly: boolean;
  /** Shop sells mostly electronics, so an offer no keyword rule recognises still counts as electronics. */
  electronics: boolean;
  url?: string;
  urls?: string[];
  /** Feeds polled every couple of minutes in loop mode, for alerts (newest threads first). */
  fastUrls?: string[];
  category?: string;
  /** Max items per run for catalog-style adapters (Shopify, Woo). */
  limit?: number;
}

export interface Http {
  text(url: string, init?: { accept?: string }): Promise<string>;
  json<T = unknown>(url: string): Promise<T>;
}

export interface SourceAdapter {
  fetch(source: SourceConfig, http: Http): Promise<RawOffer[]>;
  /**
   * fetch() returns every promo the source runs right now (a shop's promo pages, not a rolling
   * feed), so a product missing from a successful fetch is no longer on promotion.
   */
  complete?: boolean;
  /** Opens one offer's page: does it still run, and what the feed left out (Pepper temperature). */
  checkOffer?(url: string, http: Http): Promise<OfferCheck>;
}

export interface OfferCheck {
  /** 'unknown' when the page cannot tell (layout change, captcha). */
  status: 'active' | 'expired' | 'unknown';
  temperature?: number;
}
