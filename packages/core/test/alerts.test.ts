import { describe, expect, it } from 'vitest';
import { alertMessage, type AlertCandidate } from '../src/alerts';

const base: AlertCandidate = {
  productId: 1,
  kind: 'hot',
  title: 'Karta graficzna Gigabyte Radeon RX 9070 XT Gaming OC 16 GB',
  url: 'https://www.pepper.pl/promocje/rx-9070-xt-1',
  shop: 'Morele.net',
  category: 'Karty graficzne',
  price: 2599,
  temperature: 140,
  ageMinutes: 38,
  realDiscountPct: null,
  referencePrice: null,
  flags: [],
  aiSummary: null,
};

describe('alertMessage', () => {
  it('gorący wątek: temperatura i wiek w tytule, w pierwszej godzinie najwyższy priorytet', () => {
    const m = alertMessage(base, 'temat');
    expect(m.title).toBe('🔥 140° w 38 min · Karty graficzne');
    expect(m.message).toBe('Karta graficzna Gigabyte Radeon RX 9070 XT Gaming OC 16 GB\n2599 zł · Morele.net');
    expect(m.priority).toBe(5);
    expect(m.click).toBe(base.url);
    expect(alertMessage({ ...base, ageMinutes: 200 }, 'temat').priority).toBe(4);
  });
  it('rabat: realny procent i cena odniesienia, błąd cenowy ostrzega w tytule', () => {
    const m = alertMessage({ ...base, kind: 'discount', realDiscountPct: 27.4, referencePrice: 3579, temperature: null }, 'temat');
    expect(m.title).toBe('💸 Rabat −27% realnie · Karty graficzne');
    expect(m.message).toContain('(najniżej z 30 dni: 3579 zł)');
    const error = alertMessage({ ...base, kind: 'discount', realDiscountPct: 85, flags: ['possible-price-error'] }, 'temat');
    expect(error.title).toMatch(/^⚠ Możliwy błąd cenowy −85%/);
    expect(error.priority).toBe(5);
  });
  it('werdykt AI dokleja podsumowanie', () => {
    const m = alertMessage({ ...base, kind: 'super', aiSummary: 'Najniższa cena od premiery.' }, 'temat');
    expect(m.title).toBe('⭐ AI: super · Karty graficzne');
    expect(m.message.split('\n')).toHaveLength(3);
  });
});
