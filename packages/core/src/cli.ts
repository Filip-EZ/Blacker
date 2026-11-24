import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { config as loadEnv } from 'dotenv';
import { createAiClient, reviewBatch } from './ai';
import { alertMessage, sendNtfy } from './alerts';
import { loadConfig } from './config';
import { createDb } from './db';
import { envValue } from './env';
import { errorMessage } from './errors';
import { loop } from './loop';
import { run } from './run';

const root = (p: string) => fileURLToPath(new URL(`../../../${p}`, import.meta.url));
loadEnv({ path: [root('.env.local'), root('.env')], quiet: true });

const { values } = parseArgs({
  options: {
    source: { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    'no-ai': { type: 'boolean', default: false },
    'ai-dry': { type: 'boolean', default: false },
    top: { type: 'string', default: '15' },
    // Watch mode for one GitHub Actions shift: quick cycles every 2 min, full runs every 15.
    loop: { type: 'boolean', default: false },
    minutes: { type: 'string', default: '330' },
    'test-alert': { type: 'boolean', default: false },
    config: { type: 'string', default: root('config/sources.yaml') },
  },
});

const { settings, sources: all } = loadConfig(values.config);
const wanted = values.source?.split(',');
// On CI (GitHub sets CI=true) sources that block datacenter IPs are left to the local task.
const sources = all.filter((s) => (wanted ? wanted.includes(s.id) : s.enabled && !(process.env.CI && s.localOnly)));
if (wanted) {
  const unknown = wanted.filter((w) => !all.some((s) => s.id === w));
  if (unknown.length) throw new Error(`Nieznane źródła: ${unknown.join(', ')}`);
}

if (values['test-alert']) {
  const topic = envValue('NTFY_TOPIC');
  if (!topic) throw new Error('NTFY_TOPIC nie jest ustawiony.');
  await sendNtfy(alertMessage({
    productId: 0,
    kind: 'hot',
    title: 'Test alertu Blacker: tak będzie wyglądać gorący podzespół',
    url: 'https://www.pepper.pl/grupa/podzespoly-komputerowe',
    shop: 'Pepper.pl',
    category: 'Karty graficzne',
    price: 1999,
    temperature: 120,
    ageMinutes: 25,
    realDiscountPct: null,
    referencePrice: null,
    flags: [],
    aiSummary: null,
  }, topic));
  console.log('Wysłano alert testowy.');
  process.exit(0);
}

if (values.loop) {
  await loop({ settings, sources, db: createDb(), minutes: Number(values.minutes) });
  process.exit(0);
}

const dryRun = values['dry-run'] || values['ai-dry'];
const results = await run({ settings, sources, db: dryRun ? null : createDb(), ai: !values['no-ai'] }).catch((err) => {
  console.error(`Błąd: ${errorMessage(err)}`);
  process.exit(1);
});

if (dryRun) {
  const top = results.slice(0, Number(values.top));
  console.table(top.map(({ offer, score }) => ({
    wynik: score.score,
    rabat: score.realDiscountPct != null ? `${score.realDiscountPct}%` : '',
    cena: offer.price,
    'ref.': score.referencePrice ?? '',
    '°': offer.temperature ?? '',
    sklep: offer.shopName.slice(0, 14),
    kategoria: offer.segment?.slice(0, 16) ?? '',
    tytuł: offer.title.slice(0, 50),
    flagi: score.flags.join(','),
  })));

  if (values['ai-dry']) {
    const sample = top.slice(0, 3).map(({ offer, score }, id) => ({
      id,
      title: offer.title,
      shop: offer.shopName,
      price: offer.price,
      referencePrice: score.referencePrice ?? null,
      realDiscountPct: score.realDiscountPct ?? null,
      temperature: offer.temperature ?? null,
      flags: score.flags,
      category: offer.segment ?? null,
      inStock: offer.inStock ?? null,
    }));
    const { reviews, usage } = await reviewBatch(createAiClient(), sample);
    for (const c of sample) console.log(`\n[${c.id}] ${c.title}\n   →`, reviews.get(c.id) ?? '(brak oceny)');
    console.log(`\nTokeny in/out: ${usage.input_tokens}/${usage.output_tokens}`);
  }
}
