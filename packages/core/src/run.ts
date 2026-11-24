import { runAiReviews } from './ai';
import { sendAlerts } from './alerts';
import { adapters } from './adapters';
import { classifyOffer, OUTSIDE } from './category';
import type { Settings } from './config';
import type { Db } from './db';
import { errorMessage } from './errors';
import { BlockedError, createHttp } from './http';
import { scoreOffer, type Score } from './scoring';
import { expireMissing, expireStale, pruneRuns, recordRun, saveOffers } from './store';
import type { Http, RawOffer, SourceConfig } from './types';
import { verifyOffers } from './verify';

export interface RunOptions {
  settings: Settings;
  sources: SourceConfig[];
  /** null = dry run: fetch and score without touching the database. */
  db: Db | null;
  ai: boolean;
  log?: (msg: string) => void;
  /** Shared by the loop, so the per-host rate limit and robots.txt cache span all cycles. */
  http?: Http;
}

export interface DryResult {
  offer: RawOffer;
  score: Score;
}

export async function run({ settings, sources, db, ai, log = console.log, http = createHttp({ delayMs: settings.requestDelayMs }) }: RunOptions): Promise<DryResult[]> {
  const dry: DryResult[] = [];

  // Sources hit different hosts, so they run in parallel; the per-host rate limit lives in http.
  await Promise.all(sources.map(async (source) => {
    const started = Date.now();
    try {
      const adapter = adapters[source.adapter];
      const { offers, kept } = await fetchClassified(source, http, settings);
      const skipped = offers.length > kept.length ? ` (+${offers.length - kept.length} poza elektroniką)` : '';
      if (db) {
        const stats = await saveOffers(db, source, kept, settings);
        // An empty page is more likely a layout change than every promo ending at once.
        const missing = adapter.complete && offers.length ? await expireMissing(db, source.id, offers.map((o) => o.url)) : 0;
        log(`✓ ${source.id}: ${stats.offers} ofert${skipped}, ${stats.snapshots} nowych cen, ${stats.deals} deali${missing ? `, ${missing} zniknęło ze sklepu` : ''}`);
      } else {
        // No DB means no history: scores reflect Omnibus, strikethrough prices and Pepper only.
        dry.push(...kept.map((offer) => ({ offer, score: scoreOffer(offer) })));
        log(`✓ ${source.id}: ${kept.length} ofert${skipped}`);
      }
      if (db) await recordRun(db, { sourceId: source.id, ok: true, offers: offers.length, durationMs: Date.now() - started });
    } catch (err) {
      const message = errorMessage(err);
      log(`${err instanceof BlockedError ? '⊘' : '✗'} ${source.id}: ${message}`);
      if (db) await recordRun(db, { sourceId: source.id, ok: false, error: message.slice(0, 500), durationMs: Date.now() - started });
    }
  }));

  if (db) {
    await expireStale(db);
    // Before AI, so no review is spent on a deal that already ended.
    await verifyOffers(db, sources, http, settings, log);
    await pruneRuns(db);
    if (ai) await runAiReviews(db, settings, log);
    await sendAlerts(db, settings, log);
  }
  return dry.sort((a, b) => b.score.score - a.score.score);
}

/** Fetches a source and tags each offer with its electronics category; kept = what goes to the database. */
export async function fetchClassified(source: SourceConfig, http: Http, settings: Settings) {
  const offers = (await adapters[source.adapter].fetch(source, http)).map((o) => ({ ...o, segment: classifyOffer(o, source.electronics) }));
  return { offers, kept: settings.electronicsOnly ? offers.filter((o) => o.segment !== OUTSIDE) : offers };
}
