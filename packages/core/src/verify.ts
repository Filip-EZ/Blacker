import { and, desc, eq, gt, inArray, isNull, lt, ne, notExists, notInArray, or, sql } from 'drizzle-orm';
import { adapters } from './adapters';
import { OUTSIDE, PC_PARTS, type Category } from './category';
import type { Settings } from './config';
import type { Db } from './db';
import { alerts, deals, priceSnapshots, products, shops } from './db/schema';
import { errorMessage } from './errors';
import { BlockedError } from './http';
import { saveOffers } from './store';
import type { Http, OfferCheck, RawOffer, SourceConfig } from './types';

const HOUR = 3_600_000;
/** An active deal is checked again after this long. */
const RECHECK_DEAL_MS = 2 * HOUR;
/** A fresh thread without a deal: its temperature is checked again after this long, while it is young. */
const RECHECK_FRESH_MS = 6 * HOUR;
const FRESH_MS = 72 * HOUR;

export interface VerifyOptions {
  /** Pages to open in total. */
  limit: number;
  /** Re-check active deals for expiry first (full runs). */
  deals: boolean;
  /** Fresh threads: first seen within freshMs, read again after recheckMs, optionally only these categories. */
  freshMs: number;
  recheckMs: number;
  segments?: readonly Category[];
  /**
   * Loop mode: young threads that already became deals are followed too, until their "hot" alert
   * went out, so a deal at 80° is seen crossing 100°. Logs only when something happened.
   */
  track?: boolean;
}

/**
 * Opens the pages of offers from sources that can check them (Pepper threads), up to
 * settings.verifyPerRun per run; the per-host rate limit sets the pace. Two jobs, in this order:
 * 1. Active deals: one that ended on the source is expired for good (RSS keeps listing them).
 * 2. Fresh electronics threads without a deal: the page shows the temperature the RSS left out,
 *    and a hot one is saved again so it becomes a deal. PC parts go first.
 */
export async function verifyOffers(
  db: Db,
  sources: SourceConfig[],
  http: Http,
  settings: Settings,
  log: (msg: string) => void = console.log,
  opts: VerifyOptions = { limit: settings.verifyPerRun, deals: true, freshMs: FRESH_MS, recheckMs: RECHECK_FRESH_MS },
) {
  const checkable = sources.filter((s) => adapters[s.adapter].checkOffer);
  if (!checkable.length || !opts.limit) return;
  const now = Date.now();
  const ids = checkable.map((s) => s.id);
  const live = inArray(deals.status, ['new', 'starred']);

  const columns = {
    productId: products.id,
    sourceId: products.sourceId,
    url: products.url,
    title: products.title,
    category: products.category,
    segment: products.segment,
    image: products.image,
    shopName: shops.name,
    shopDomain: shops.domain,
    dealId: deals.id,
  };
  const dealRows = !opts.deals ? [] : await db
    .select(columns)
    .from(products)
    .innerJoin(shops, eq(products.shopId, shops.id))
    .innerJoin(deals, eq(deals.productId, products.id))
    .where(and(inArray(products.sourceId, ids), live, or(isNull(products.checkedAt), lt(products.checkedAt, new Date(now - RECHECK_DEAL_MS)))))
    .orderBy(sql`${products.checkedAt} asc nulls first`, desc(deals.score))
    .limit(opts.limit);

  const room = opts.limit - dealRows.length;
  const expiredForGood = and(eq(deals.status, 'expired'), sql`coalesce(${deals.expiredReason}, '') in ('gone', 'focus')`);
  const freshRows = room > 0
    ? await db
      .select({ ...columns, price: sql<number | null>`(select ${priceSnapshots.price} from ${priceSnapshots} where ${priceSnapshots.productId} = ${products.id} order by ${priceSnapshots.fetchedAt} desc limit 1)` })
      .from(products)
      .innerJoin(shops, eq(products.shopId, shops.id))
      .leftJoin(deals, eq(deals.productId, products.id))
      .where(and(
        inArray(products.sourceId, ids),
        isNull(products.goneAt),
        ne(products.segment, OUTSIDE),
        opts.segments ? inArray(products.segment, [...opts.segments]) : undefined,
        // Posting time when the feed gives it: a thread first seen today may be days old.
        gt(sql`coalesce(${products.postedAt}, ${products.firstSeen})`, new Date(now - opts.freshMs)),
        // Still in the feeds, so it was not just a one-off.
        gt(products.lastSeen, new Date(now - RECHECK_FRESH_MS)),
        or(isNull(products.checkedAt), lt(products.checkedAt, new Date(now - opts.recheckMs))),
        dealRows.length ? notInArray(products.id, dealRows.map((r) => r.productId)) : undefined,
        opts.track
          ? and(
            or(isNull(deals.id), and(ne(deals.status, 'hidden'), sql`not (${expiredForGood})`)),
            notExists(db.select({ id: alerts.id }).from(alerts).where(and(eq(alerts.productId, products.id), eq(alerts.kind, 'hot')))),
          )
          // No deal yet, or one that expired on its score; hidden and off-focus ones stay put.
          : or(isNull(deals.id), and(eq(deals.status, 'expired'), sql`not (${expiredForGood})`)),
      ))
      .orderBy(
        sql`${products.checkedAt} is null desc`,
        sql`${inArray(products.segment, [...PC_PARTS])} desc`,
        sql`coalesce(${products.postedAt}, ${products.firstSeen}) desc`,
      )
      .limit(room)
    : [];

  const results: { row: (typeof freshRows)[number] | (typeof dealRows)[number]; check: OfferCheck }[] = [];
  let failed = 0;
  for (const row of [...dealRows, ...freshRows]) {
    try {
      results.push({ row, check: await adapters[checkable.find((s) => s.id === row.sourceId)!.adapter].checkOffer!(row.url, http) });
    } catch (err) {
      // Blocked means every further page would be blocked too; anything else is just this page.
      if (err instanceof BlockedError) {
        log(`Weryfikacja przerwana: ${errorMessage(err)}`);
        break;
      }
      failed++;
    }
  }
  if (!results.length) return;

  const at = new Date();
  const gone = results.filter((r) => r.check.status === 'expired').map((r) => r.row.productId);
  await db.update(products).set({ checkedAt: at }).where(inArray(products.id, results.map((r) => r.row.productId)));
  if (gone.length) {
    await db.update(products).set({ goneAt: at }).where(inArray(products.id, gone));
    await db
      .update(deals)
      .set({ status: 'expired', expiredReason: 'gone', updatedAt: at })
      .where(and(inArray(deals.productId, gone), live));
  }
  for (const r of results) {
    if (r.check.temperature != null) await db.update(products).set({ temperature: r.check.temperature }).where(eq(products.id, r.row.productId));
  }

  // Fresh threads that turned out hot: saving them again scores them with the temperature.
  let promoted = 0;
  for (const source of checkable) {
    const offers: RawOffer[] = results.flatMap(({ row, check }) =>
      row.sourceId === source.id && check.status === 'active' && check.temperature != null && 'price' in row && row.price != null
        ? [{
          url: row.url,
          shopName: row.shopName,
          shopDomain: row.shopDomain,
          title: row.title,
          price: row.price,
          currency: 'PLN',
          temperature: check.temperature,
          category: row.category ?? undefined,
          segment: (row.segment ?? undefined) as Category | undefined,
          image: row.image ?? undefined,
        }]
        : []);
    if (offers.length) promoted += (await saveOffers(db, source, offers, settings)).deals;
  }

  // Every couple of minutes in the loop; re-saved tracked deals count as "nowe" there, so only expiries are worth a line.
  if (opts.track && !gone.length) return;
  log(
    `${opts.track ? 'Śledzenie' : 'Weryfikacja'}: ${dealRows.length} okazji i ${freshRows.length} świeżych wątków, wygasło ${gone.length}, nowe okazje ${promoted}` +
      (failed ? `, błędy ${failed}` : '') +
      (results.some((r) => r.check.status === 'unknown') ? `, nieczytelne ${results.filter((r) => r.check.status === 'unknown').length}` : '') +
      '.',
  );
}
