import { boolean, doublePrecision, index, integer, pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core';

const createdAt = () => timestamp({ withTimezone: true }).notNull().defaultNow();

export const shops = pgTable('shops', {
  id: serial().primaryKey(),
  name: text().notNull().unique(),
  domain: text().notNull(),
});

export const products = pgTable('products', {
  id: serial().primaryKey(),
  shopId: integer().notNull().references(() => shops.id),
  /** config/sources.yaml id the product was last seen through. */
  sourceId: text().notNull(),
  tier: text().$type<'aggregator' | 'big' | 'small'>().notNull(),
  url: text().notNull().unique(),
  title: text().notNull(),
  category: text(),
  /** Electronics category from the keyword rules (src/category.ts); the AI may refine it per deal. */
  segment: text(),
  /** When the source posted it (Pepper pubDate); null for shops. */
  postedAt: timestamp({ withTimezone: true }),
  /** Last known Pepper temperature; most feeds leave it out, so it is kept between runs. */
  temperature: integer(),
  /** Last time the offer's own page was opened (Pepper thread: still running? temperature?). */
  checkedAt: timestamp({ withTimezone: true }),
  /** The source confirmed the offer ended (Pepper "wygasła", thread removed); it never becomes a deal again. */
  goneAt: timestamp({ withTimezone: true }),
  gtin: text(),
  image: text(),
  firstSeen: createdAt(),
  lastSeen: createdAt(),
});

export const priceSnapshots = pgTable(
  'price_snapshots',
  {
    id: serial().primaryKey(),
    productId: integer().notNull().references(() => products.id),
    price: doublePrecision().notNull(),
    regularPrice: doublePrecision(),
    omnibusLow30d: doublePrecision(),
    inStock: boolean(),
    temperature: integer(),
    fetchedAt: createdAt(),
  },
  (t) => [index('snapshots_product_time').on(t.productId, t.fetchedAt)],
);

export type DealStatus = 'new' | 'starred' | 'hidden' | 'expired';
/**
 * Why a deal expired. gone = the source confirmed it ended (Pepper "wygasła", page removed) and it
 * never comes back; missing = no longer on the shop's promo page; ended = promo end time passed;
 * stale = not seen in any feed for 48 h; score = price went up or the score fell below the minimum;
 * focus = outside electronics.
 */
export type ExpiredReason = 'gone' | 'missing' | 'ended' | 'stale' | 'score' | 'focus';
export type AiVerdict = 'super' | 'ok' | 'słabe' | 'podejrzane';

/** One row per product: the current deal for it, updated as the price moves. */
export const deals = pgTable(
  'deals',
  {
    id: serial().primaryKey(),
    productId: integer().notNull().unique().references(() => products.id),
    price: doublePrecision().notNull(),
    referencePrice: doublePrecision(),
    realDiscountPct: doublePrecision(),
    score: integer().notNull(),
    flags: text().array().notNull().default([]),
    temperature: integer(),
    inStock: boolean(),
    endsAt: timestamp({ withTimezone: true }),
    status: text().$type<DealStatus>().notNull().default('new'),
    expiredReason: text().$type<ExpiredReason>(),
    /** When the current price was first seen as a deal; reset on price change. */
    detectedAt: createdAt(),
    updatedAt: createdAt(),
    aiVerdict: text().$type<AiVerdict>(),
    aiSummary: text(),
    aiCategory: text(),
    aiReason: text(),
    /** Price the AI verdict refers to; a new price means a new review. */
    aiPrice: doublePrecision(),
    aiAt: timestamp({ withTimezone: true }),
  },
  (t) => [index('deals_score').on(t.status, t.score)],
);

/** Adapter health: one row per source per run. */
export const sourceRuns = pgTable('source_runs', {
  id: serial().primaryKey(),
  sourceId: text().notNull(),
  ok: boolean().notNull(),
  offers: integer().notNull().default(0),
  error: text(),
  startedAt: createdAt(),
  durationMs: integer(),
});

export type AlertKind = 'hot' | 'discount' | 'super';

/** Push notifications already sent: one row per product and kind, so nothing is sent twice. */
export const alerts = pgTable(
  'alerts',
  {
    id: serial().primaryKey(),
    productId: integer().notNull().references(() => products.id),
    kind: text().$type<AlertKind>().notNull(),
    /** Price in the last alert; a further drop sends a new one. */
    price: doublePrecision().notNull(),
    sentAt: createdAt(),
  },
  (t) => [uniqueIndex('alerts_product_kind').on(t.productId, t.kind)],
);
