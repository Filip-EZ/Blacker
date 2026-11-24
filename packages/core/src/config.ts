import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { z } from 'zod';
import { adapters } from './adapters';
import type { SourceConfig } from './types';

const Source = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  adapter: z.enum(Object.keys(adapters) as [string, ...string[]]),
  tier: z.enum(['aggregator', 'big', 'small']),
  enabled: z.boolean().default(true),
  localOnly: z.boolean().default(false),
  electronics: z.boolean().default(false),
  url: z.url().optional(),
  urls: z.array(z.url()).optional(),
  fastUrls: z.array(z.url()).optional(),
  category: z.string().optional(),
  limit: z.number().int().positive().optional(),
});

const Config = z.object({
  settings: z.object({
    minScoreToStore: z.number().default(35),
    aiThreshold: z.number().default(60),
    aiDailyLimit: z.number().int().default(300),
    aiBatchSize: z.number().int().min(1).max(50).default(20),
    requestDelayMs: z.number().int().default(3000),
    electronicsOnly: z.boolean().default(true),
    verifyPerRun: z.number().int().min(0).default(40),
    alerts: z
      .object({
        /** Pepper temperature that makes a PC part thread hot... */
        hotTemperature: z.number().default(100),
        /** ...or this much while it is younger than fastMinutes (it heats up fast). */
        fastTemperature: z.number().default(50),
        fastMinutes: z.number().default(60),
        /** Only threads first seen this recently; older ones were either alerted or missed for good. */
        maxAgeHours: z.number().default(12),
        /** Verified real discount on a PC part in a shop. */
        minDiscountPct: z.number().default(20),
        aiSuper: z.boolean().default(true),
        /** Cap per cycle, so a backlog does not ring the phone 30 times in a row. */
        maxPerCycle: z.number().int().default(8),
      })
      .prefault({}),
    loop: z
      .object({
        /** Quick cycle: newest Pepper threads (fastUrls) and temperatures of young PC part threads. */
        fastEverySeconds: z.number().int().default(120),
        /** Full scrape of all sources, verification and AI. */
        fullEveryMinutes: z.number().int().default(15),
        /** Thread pages checked per quick cycle. */
        trackPerCycle: z.number().int().default(12),
        /** A young PC part thread's temperature is read again after this long. */
        trackEveryMinutes: z.number().int().default(5),
      })
      .prefault({}),
  }),
  sources: z.array(Source).refine((s) => new Set(s.map((x) => x.id)).size === s.length, 'id źródeł muszą być unikalne'),
});

export type Settings = z.infer<typeof Config>['settings'];

export function loadConfig(path: string): { settings: Settings; sources: SourceConfig[] } {
  return Config.parse(parse(readFileSync(path, 'utf8')));
}
