import { and, desc, eq, gt, gte, inArray, isNull, or, sql } from 'drizzle-orm';
import { PC_FOCUS } from './category';
import type { Settings } from './config';
import type { Db } from './db';
import { alerts, deals, priceSnapshots, products, shops, type AlertKind } from './db/schema';
import { envValue } from './env';
import { errorMessage } from './errors';

export interface AlertCandidate {
  productId: number;
  kind: AlertKind;
  title: string;
  url: string;
  shop: string;
  category: string | null;
  price: number;
  temperature: number | null;
  /** Minutes since the thread was posted. */
  ageMinutes: number;
  realDiscountPct: number | null;
  referencePrice: number | null;
  flags: string[];
  aiSummary: string | null;
}

/** A further price drop of at least this much sends the same kind of alert again. */
const REPEAT_DROP = 0.97;

const pln = (n: number) => `${n.toLocaleString('pl-PL', { maximumFractionDigits: 2 })} zł`;

function ago(minutes: number) {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`;
  return `${Math.round(minutes / 60)} h`;
}

/** ntfy JSON message (https://docs.ntfy.sh/publish/#publish-as-json). Pure, so it is easy to test. */
export function alertMessage(c: AlertCandidate, topic: string) {
  const where = `${pln(c.price)} · ${c.shop}`;
  const discount = c.realDiscountPct != null && c.realDiscountPct > 0 ? `−${Math.round(c.realDiscountPct)}% realnie` : undefined;
  const priceError = c.flags.includes('possible-price-error');
  const lines = [c.title, where];
  let title: string;
  let tags: string[];
  let priority: number;

  if (c.kind === 'hot') {
    title = `🔥 ${c.temperature}° w ${ago(c.ageMinutes)} · ${c.category ?? 'Podzespoły'}`;
    tags = ['fire'];
    // Heating up within the first hour is the "gone in minutes" kind: make the phone ring.
    priority = c.ageMinutes <= 60 ? 5 : 4;
  } else if (c.kind === 'discount') {
    title = `${priceError ? '⚠ Możliwy błąd cenowy' : '💸 Rabat'} ${discount ?? ''} · ${c.category ?? 'Podzespoły'}`.replace(/\s+/g, ' ');
    if (c.referencePrice != null) lines[1] += ` (najniżej z 30 dni: ${pln(c.referencePrice)})`;
    tags = ['moneybag'];
    priority = priceError || (c.realDiscountPct ?? 0) >= 40 ? 5 : 4;
  } else {
    title = `⭐ AI: super · ${c.category ?? 'Elektronika'}`;
    if (discount) lines[1] += ` · ${discount}`;
    if (c.aiSummary) lines.push(c.aiSummary);
    tags = ['star'];
    priority = 4;
  }

  return { topic, title, message: lines.join('\n'), tags, priority, click: c.url, actions: [{ action: 'view', label: 'Otwórz', url: c.url }] };
}

/** Offers that deserve a push now and did not get one (or got one at a higher price). */
export async function findAlerts(db: Db, settings: Settings): Promise<AlertCandidate[]> {
  const a = settings.alerts;
  const now = Date.now();
  const sent = (kind: AlertKind) =>
    db.select({ productId: alerts.productId, price: alerts.price }).from(alerts).where(eq(alerts.kind, kind)).as(`sent_${kind}`);
  const pcPart = inArray(sql`coalesce(${deals.aiCategory}, ${products.segment})`, [...PC_FOCUS]);
  const live = inArray(deals.status, ['new', 'starred']);
  const base = {
    productId: products.id,
    title: products.title,
    url: products.url,
    shop: shops.name,
    category: sql<string | null>`coalesce(${deals.aiCategory}, ${products.segment})`,
    temperature: products.temperature,
    ageMinutes: sql<number>`extract(epoch from (now() - coalesce(${products.postedAt}, ${products.firstSeen}))) / 60`,
    realDiscountPct: deals.realDiscountPct,
    referencePrice: deals.referencePrice,
    flags: sql<string[]>`coalesce(${deals.flags}, '{}')`,
    aiSummary: deals.aiSummary,
  };

  // Hot: a young PC part thread whose temperature crossed the bar. It may have no deal row yet.
  const hotSent = sent('hot');
  const latestPrice = sql<number>`coalesce(${deals.price}, (select ${priceSnapshots.price} from ${priceSnapshots} where ${priceSnapshots.productId} = ${products.id} order by ${priceSnapshots.fetchedAt} desc limit 1))`;
  const hot = await db
    .select({ ...base, price: latestPrice })
    .from(products)
    .innerJoin(shops, eq(products.shopId, shops.id))
    .leftJoin(deals, eq(deals.productId, products.id))
    .leftJoin(hotSent, eq(hotSent.productId, products.id))
    .where(and(
      isNull(hotSent.productId),
      isNull(products.goneAt),
      inArray(sql`coalesce(${deals.aiCategory}, ${products.segment})`, [...PC_FOCUS]),
      // The real posting time: category feeds also list threads that are days old.
      gt(products.postedAt, new Date(now - a.maxAgeHours * 3_600_000)),
      or(
        gte(products.temperature, a.hotTemperature),
        and(gte(products.temperature, a.fastTemperature), gt(products.postedAt, new Date(now - a.fastMinutes * 60_000))),
      ),
      // Hidden by the user, or confirmed ended / off-focus: no push.
      sql`coalesce(${deals.status}, 'new') <> 'hidden'`,
      sql`not (coalesce(${deals.status}, '') = 'expired' and coalesce(${deals.expiredReason}, '') in ('gone', 'focus'))`,
    ))
    .orderBy(desc(products.temperature))
    .limit(a.maxPerCycle);

  const dealAlerts = async (kind: 'discount' | 'super') => {
    const prev = sent(kind);
    return db
      .select({ ...base, price: deals.price })
      .from(deals)
      .innerJoin(products, eq(deals.productId, products.id))
      .innerJoin(shops, eq(products.shopId, shops.id))
      .leftJoin(prev, eq(prev.productId, products.id))
      .where(and(
        live,
        or(isNull(deals.endsAt), gt(deals.endsAt, new Date())),
        or(isNull(prev.productId), sql`${deals.price} < ${prev.price} * ${REPEAT_DROP}`),
        kind === 'discount'
          ? and(
            pcPart,
            gte(deals.realDiscountPct, a.minDiscountPct),
            // A discount only against the shop's own strikethrough price is not verified.
            sql`not ('no-baseline' = any(${deals.flags}))`,
          )
          : and(pcPart, eq(deals.aiVerdict, 'super')),
      ))
      .orderBy(desc(deals.score))
      .limit(a.maxPerCycle);
  };
  const [discount, superDeals] = await Promise.all([dealAlerts('discount'), a.aiSuper ? dealAlerts('super') : []]);

  return [
    ...superDeals.map((r) => ({ ...r, kind: 'super' as const })),
    ...hot.map((r) => ({ ...r, kind: 'hot' as const })),
    ...discount.map((r) => ({ ...r, kind: 'discount' as const })),
  ].map((r) => ({ ...r, ageMinutes: Number(r.ageMinutes), price: Number(r.price) }));
}

export async function sendNtfy(message: ReturnType<typeof alertMessage>) {
  const server = envValue('NTFY_URL') ?? 'https://ntfy.sh';
  const res = await fetch(server, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`ntfy ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

/**
 * Sends pushes for new candidates, at most settings.alerts.maxPerCycle, and remembers them.
 * One product gets one push per cycle even if it qualifies for several kinds; the other kinds are
 * still recorded, so they do not arrive one after another.
 */
export async function sendAlerts(db: Db, settings: Settings, log: (msg: string) => void = console.log) {
  const topic = envValue('NTFY_TOPIC');
  if (!topic) return;
  const candidates = await findAlerts(db, settings);
  const pushed = new Set<number>();
  let sent = 0;
  for (const c of candidates) {
    const duplicate = pushed.has(c.productId);
    if (!duplicate && sent >= settings.alerts.maxPerCycle) break;
    try {
      if (!duplicate) {
        await sendNtfy(alertMessage(c, topic));
        sent++;
        pushed.add(c.productId);
      }
      await db
        .insert(alerts)
        .values({ productId: c.productId, kind: c.kind, price: c.price })
        .onConflictDoUpdate({ target: [alerts.productId, alerts.kind], set: { price: c.price, sentAt: new Date() } });
    } catch (err) {
      // Not recorded, so the next cycle tries again.
      log(`Alert nie wyszedł: ${errorMessage(err)}`);
      break;
    }
  }
  if (sent) log(`Alerty: wysłano ${sent}.`);
}
