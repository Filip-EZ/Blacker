import { PC_PARTS } from './category';
import type { Settings } from './config';
import type { Db } from './db';
import { sendAlerts } from './alerts';
import { errorMessage } from './errors';
import { createHttp } from './http';
import { fetchClassified, run } from './run';
import { saveOffers } from './store';
import type { SourceConfig } from './types';
import { verifyOffers } from './verify';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Keeps watching for `minutes` (one GitHub Actions shift). Every fastEverySeconds a quick cycle:
 * the newest Pepper threads (fastUrls), the temperature of young PC part threads, and alerts.
 * Every fullEveryMinutes a full run of all sources with verification and AI instead.
 * A failing cycle is logged and the loop goes on.
 */
export async function loop({ settings, sources, db, minutes, log = console.log }: {
  settings: Settings;
  sources: SourceConfig[];
  db: Db;
  minutes: number;
  log?: (msg: string) => void;
}) {
  const http = createHttp({ delayMs: settings.requestDelayMs });
  const stamp = (msg: string) => log(`[${new Date().toLocaleTimeString('pl-PL', { timeZone: 'Europe/Warsaw' })}] ${msg}`);
  const { fastEverySeconds, fullEveryMinutes, trackPerCycle, trackEveryMinutes } = settings.loop;
  const end = Date.now() + minutes * 60_000;
  let nextFull = 0;

  while (Date.now() < end) {
    const started = Date.now();
    try {
      if (started >= nextFull) {
        nextFull = started + fullEveryMinutes * 60_000;
        await run({ settings, sources, db, ai: true, log: stamp, http });
      } else {
        await quickCycle(db, sources, http, settings, stamp, trackPerCycle, trackEveryMinutes);
      }
    } catch (err) {
      stamp(`✗ cykl: ${errorMessage(err)}`);
    }
    await sleep(Math.max(1000, started + fastEverySeconds * 1000 - Date.now()));
  }
}

async function quickCycle(
  db: Db,
  sources: SourceConfig[],
  http: ReturnType<typeof createHttp>,
  settings: Settings,
  log: (msg: string) => void,
  trackPerCycle: number,
  trackEveryMinutes: number,
) {
  const fast = sources.filter((s) => s.fastUrls?.length);
  for (const source of fast) {
    try {
      const { kept } = await fetchClassified({ ...source, urls: source.fastUrls }, http, settings);
      await saveOffers(db, source, kept, settings);
    } catch (err) {
      log(`✗ ${source.id} (szybki): ${errorMessage(err)}`);
    }
  }
  await verifyOffers(db, fast, http, settings, log, {
    limit: trackPerCycle,
    deals: false,
    segments: PC_PARTS,
    freshMs: settings.alerts.maxAgeHours * 3_600_000,
    recheckMs: trackEveryMinutes * 60_000,
    track: true,
  });
  await sendAlerts(db, settings, log);
}
