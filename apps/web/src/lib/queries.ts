import { CATEGORIES, PC_PARTS } from '@blacker/core/category';
import { schema } from '@blacker/core/db';
import { and, desc, eq, gt, gte, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { getDb } from './db';
import { PC_PARTS_FILTER, type DealFilters } from './filters';

const { deals, products, shops, priceSnapshots, sourceRuns } = schema;

const PERIOD_MS = { '24h': 86_400_000, live: 7_200_000 } as const;
const ACTIVE = ['new', 'starred'] as const;

/** The AI's category when it reviewed the deal, otherwise the keyword rules' one. */
const category = sql<string | null>`coalesce(${deals.aiCategory}, ${products.segment})`;

/** Not expired, and the promo end time (x-kom Gorący strzał) has not passed since the last scrape. */
function live(status: SQL = inArray(deals.status, [...ACTIVE])) {
  return and(status, or(isNull(deals.endsAt), gt(deals.endsAt, new Date())));
}

function where(f: DealFilters): SQL | undefined {
  return and(
    f.view === 'active' ? live() : f.view === 'starred' ? live(eq(deals.status, 'starred')) : eq(deals.status, 'hidden'),
    f.category === PC_PARTS_FILTER ? inArray(category, [...PC_PARTS]) : f.category ? eq(category, f.category) : undefined,
    f.shop ? eq(shops.name, f.shop) : undefined,
    f.tier !== 'all' ? eq(products.tier, f.tier) : undefined,
    f.minDiscount ? gte(deals.realDiscountPct, f.minDiscount) : undefined,
    f.verdict === 'super' ? eq(deals.aiVerdict, 'super') : undefined,
    f.verdict === 'good' ? inArray(deals.aiVerdict, ['super', 'ok']) : undefined,
    f.verdict === 'clean' ? sql`${deals.aiVerdict} is distinct from 'podejrzane'` : undefined,
    f.period !== 'all' ? gte(deals.detectedAt, new Date(Date.now() - PERIOD_MS[f.period])) : undefined,
  );
}

const ORDER = {
  score: [desc(deals.score), desc(deals.detectedAt)],
  discount: [sql`${deals.realDiscountPct} desc nulls last`, desc(deals.score)],
  new: [desc(deals.detectedAt), desc(deals.score)],
  price: [deals.price, desc(deals.score)],
};

export async function listDeals(f: DealFilters, limit = 120) {
  return getDb()
    .select({
      id: deals.id,
      price: deals.price,
      referencePrice: deals.referencePrice,
      realDiscountPct: deals.realDiscountPct,
      score: deals.score,
      flags: deals.flags,
      temperature: deals.temperature,
      inStock: deals.inStock,
      status: deals.status,
      detectedAt: deals.detectedAt,
      aiVerdict: deals.aiVerdict,
      aiSummary: deals.aiSummary,
      category,
      title: products.title,
      url: products.url,
      image: products.image,
      tier: products.tier,
      shop: shops.name,
    })
    .from(deals)
    .innerJoin(products, eq(deals.productId, products.id))
    .innerJoin(shops, eq(products.shopId, shops.id))
    .where(where(f))
    .orderBy(...ORDER[f.sort])
    .limit(limit);
}

export type DealRow = Awaited<ReturnType<typeof listDeals>>[number];

/** Global numbers for the header tiles; deliberately not filtered. */
export async function summary() {
  const db = getDb();
  const dayAgo = new Date(Date.now() - 86_400_000);
  const [[counts], [last]] = await Promise.all([
    db
      .select({
        active: sql<number>`count(*)::int`,
        superCount: sql<number>`(count(*) filter (where ${deals.aiVerdict} = 'super'))::int`,
        pcParts: sql<number>`(count(*) filter (where ${inArray(category, [...PC_PARTS])}))::int`,
        newToday: sql<number>`(count(*) filter (where ${deals.detectedAt} >= ${dayAgo.toISOString()}))::int`,
      })
      .from(deals)
      .innerJoin(products, eq(deals.productId, products.id))
      .where(live()),
    db.select({ at: sql<string | null>`max(${sourceRuns.startedAt})` }).from(sourceRuns).where(eq(sourceRuns.ok, true)),
  ]);
  return { ...counts, lastRun: last?.at ? new Date(last.at) : null };
}

/** Options for the filter dropdowns: categories in the fixed order (PC parts first), shops most common first. */
export async function filterOptions() {
  const db = getDb();
  const active = live();
  const [categories, shopList] = await Promise.all([
    db
      .select({ name: category, n: sql<number>`count(*)::int` })
      .from(deals)
      .innerJoin(products, eq(deals.productId, products.id))
      .where(and(active, sql`${category} is not null`))
      .groupBy(category),
    db
      .select({ name: shops.name, n: sql<number>`count(*)::int` })
      .from(deals)
      .innerJoin(products, eq(deals.productId, products.id))
      .innerJoin(shops, eq(products.shopId, shops.id))
      .where(active)
      .groupBy(shops.name)
      .orderBy(desc(sql`count(*)`))
      .limit(60),
  ]);
  return {
    categories: categories
      .flatMap((c) => (c.name ? [{ name: c.name, n: c.n }] : []))
      .sort((a, b) => order(a.name) - order(b.name)),
    pcParts: categories.reduce((sum, c) => sum + ((PC_PARTS as readonly string[]).includes(c.name ?? '') ? c.n : 0), 0),
    shops: shopList,
  };
}

/** Position in the fixed list; categories from before the electronics focus go last. */
function order(name: string) {
  const i = (CATEGORIES as readonly string[]).indexOf(name);
  return i < 0 ? CATEGORIES.length : i;
}

export async function getDeal(id: number) {
  const db = getDb();
  const [row] = await db
    .select({ deal: deals, product: products, shop: shops.name })
    .from(deals)
    .innerJoin(products, eq(deals.productId, products.id))
    .innerJoin(shops, eq(products.shopId, shops.id))
    .where(eq(deals.id, id));
  if (!row) return undefined;
  const history = await db
    .select({
      price: priceSnapshots.price,
      regularPrice: priceSnapshots.regularPrice,
      omnibusLow30d: priceSnapshots.omnibusLow30d,
      inStock: priceSnapshots.inStock,
      fetchedAt: priceSnapshots.fetchedAt,
    })
    .from(priceSnapshots)
    .where(eq(priceSnapshots.productId, row.product.id))
    .orderBy(priceSnapshots.fetchedAt)
    .limit(2000);
  return { ...row, history };
}

export type DealDetail = NonNullable<Awaited<ReturnType<typeof getDeal>>>;

/** Latest run and 24 h success rate per source, for the health page. */
export async function sourceHealth() {
  const db = getDb();
  const dayAgo = new Date(Date.now() - 86_400_000);
  const [stats, latest] = await Promise.all([
    db
      .select({
        sourceId: sourceRuns.sourceId,
        runs: sql<number>`count(*)::int`,
        ok: sql<number>`(count(*) filter (where ${sourceRuns.ok}))::int`,
      })
      .from(sourceRuns)
      .where(gte(sourceRuns.startedAt, dayAgo))
      .groupBy(sourceRuns.sourceId),
    db
      .selectDistinctOn([sourceRuns.sourceId], {
        sourceId: sourceRuns.sourceId,
        ok: sourceRuns.ok,
        offers: sourceRuns.offers,
        error: sourceRuns.error,
        startedAt: sourceRuns.startedAt,
        durationMs: sourceRuns.durationMs,
      })
      .from(sourceRuns)
      .orderBy(sourceRuns.sourceId, desc(sourceRuns.startedAt)),
  ]);
  const lastOk = await db
    .select({ sourceId: sourceRuns.sourceId, at: sql<string>`max(${sourceRuns.startedAt})` })
    .from(sourceRuns)
    .where(eq(sourceRuns.ok, true))
    .groupBy(sourceRuns.sourceId);
  return latest.map((l) => {
    const s = stats.find((x) => x.sourceId === l.sourceId);
    const ok = lastOk.find((x) => x.sourceId === l.sourceId);
    return { ...l, runs24h: s?.runs ?? 0, ok24h: s?.ok ?? 0, lastOk: ok ? new Date(ok.at) : null };
  });
}

/** Status changes from the dashboard: star, hide, restore. Expired deals stay expired. */
export async function setDealStatus(id: number, status: 'new' | 'starred' | 'hidden') {
  await getDb().update(deals).set({ status }).where(and(eq(deals.id, id), ne(deals.status, 'expired')));
}
