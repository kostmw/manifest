import { describe, expect, it } from 'vitest';
import { percentiles, seeded, speedText, summarizeSpeed, type SpeedSample } from './speedTest';

const sample = (watch: number[], read: number, right = true, decision = 'accept'): SpeedSample => ({
  card: 'Sol Ring (CMM 410)',
  loaded: true,
  watchMs: watch,
  readMs: read,
  stages: { detect: 20, ocr: read / 2 },
  read: { name: 'Sol Ring', printing: 'CMM 410', decision, confidence: 0.95 },
  rightName: right,
  rightPrinting: right,
});

describe('speed test summary', () => {
  it('takes nearest-rank percentiles', () => {
    expect(percentiles([])).toEqual({ p50: 0, p95: 0, n: 0 });
    expect(percentiles([5, 1, 3])).toEqual({ p50: 3, p95: 5, n: 3 });
    expect(percentiles(Array.from({ length: 100 }, (_, i) => i + 1))).toMatchObject({ p50: 50, p95: 95 });
  });

  it('works out frames a second and the cards a minute recognition allows', () => {
    const summary = summarizeSpeed([sample([20, 20], 240), sample([20, 20], 240, false, 'review')]);
    expect(summary.cards).toBe(2);
    expect(summary.watchFps).toBe(50);
    // 3 frames watched (2 steady + the one read) at 20 ms, then a 240 ms read: 300 ms a card.
    expect(summary.cardsPerMinute).toBe(200);
    expect(summary.rightNames).toBe(1);
    expect(summary.added).toBe(1);
    expect(summary.stages.ocr).toMatchObject({ p50: 120, n: 2 });
  });

  it('leaves out cards whose picture could not be fetched', () => {
    const missing: SpeedSample = { ...sample([], 0, false, 'no-card'), loaded: false };
    const summary = summarizeSpeed([missing, sample([30], 300)]);
    expect(summary.cards).toBe(1);
    expect(summary.watch.n).toBe(1);
  });

  it('says it in a few lines', () => {
    const text = speedText(summarizeSpeed([sample([20], 240)]), 'Test phone');
    expect(text).toContain('Test phone');
    expect(text).toContain('Reading a card: 240 ms');
    expect(text).toContain('1/1 names');
  });

  it('makes the same frames on every device', () => {
    const a = seeded(3);
    const b = seeded(3);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
