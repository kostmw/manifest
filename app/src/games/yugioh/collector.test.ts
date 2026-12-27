import { describe, expect, it } from 'vitest';
import { codeCost, matchYugiohSetCode, parseYugiohSetCode, splitRegion } from './collector';

describe('parseYugiohSetCode', () => {
  it('reads set, region and number', () => {
    expect(parseYugiohSetCode(['LOB-EN001'])).toEqual({ numbers: ['1'], sets: ['LOB'], lang: 'en', text: 'LOB-EN001', wholeCode: true });
    expect(parseYugiohSetCode(['RA01-EN051'])).toMatchObject({ numbers: ['51'], sets: ['RA01'] });
  });

  it('reads the older codes, with a one-letter region or none', () => {
    expect(parseYugiohSetCode(['LOB-E001'])).toMatchObject({ numbers: ['1'], sets: ['LOB'], lang: 'en' });
    expect(parseYugiohSetCode(['LOB-001'])).toEqual({ numbers: ['1'], sets: ['LOB'], text: 'LOB-001', wholeCode: true });
    expect(parseYugiohSetCode(['MRD-G060'])).toMatchObject({ numbers: ['60'], lang: 'de' });
  });

  it("reads a deck's own numbering, a letter before the number", () => {
    expect(parseYugiohSetCode(['SS04-ENV01'])).toMatchObject({ numbers: ['1'], sets: ['SS04'] });
    expect(parseYugiohSetCode(['ROTD-ENSE1'])).toMatchObject({ numbers: ['1'] });
    // A letter that could be a digit misread is both.
    expect(parseYugiohSetCode(['SBCB-ENI25'])).toMatchObject({ numbers: ['125', '25'] });
  });

  it('puts up with what OCR does to a small line', () => {
    // Letters for digits after the region, another dash, a space in it, and a misread region.
    expect(parseYugiohSetCode(['RA01-ENO5I'])).toMatchObject({ numbers: ['51'], sets: ['RA01'] });
    expect(parseYugiohSetCode(['ROTD — EN 043'])).toMatchObject({ numbers: ['43'], sets: ['ROTD'] });
    expect(parseYugiohSetCode(['MP19-FN012'])).toMatchObject({ numbers: ['12'], sets: ['MP19'] });
    // The hyphen lost: the two-letter region shows where the set ends.
    expect(parseYugiohSetCode(['ROTDEN043'])).toMatchObject({ numbers: ['43'], sets: ['ROTD'] });
  });

  it('takes the first of several readings that spells a code, and keeps the text of all', () => {
    expect(parseYugiohSetCode(['LODT-EN', 'LODT-EN096'])).toMatchObject({ numbers: ['96'], sets: ['LODT'], text: 'LODT-EN / LODT-EN096' });
    expect(parseYugiohSetCode(['ODT-EN'])).toEqual({ numbers: [], sets: [], text: 'ODT-EN', wholeCode: true });
    expect(parseYugiohSetCode(['', '-'])).toBeNull();
  });
});

describe('splitRegion', () => {
  it('splits the region from the number', () => {
    expect(['EN001', 'E001', '001', 'ENV01', 'ENTKN', 'PT010', 'SE1'].map((number) => Object.values(splitRegion(number)))).toEqual([
      ['EN', '001'],
      ['E', '001'],
      ['', '001'],
      ['EN', 'V01'],
      ['EN', 'TKN'],
      ['PT', '010'],
      ['', 'SE1'],
    ]);
  });
});

describe('codeCost', () => {
  it('is the misread characters, wherever the code stands in the text', () => {
    expect(codeCost('LOB-EN001', 'LOB-EN001')).toBe(0);
    expect(codeCost('XXLOB-EN001-', 'LOB-EN001')).toBe(0);
    expect(codeCost('LOB-ENOO1', 'LOB-EN001')).toBeCloseTo(0.1);
    expect(codeCost('LOBEN001', 'LOB-EN001')).toBeCloseTo(0.2);
    expect(codeCost('LOB-ENOS2', 'LOB-EN032')).toBeCloseTo(0.39);
    expect(codeCost('', 'LOB-EN001')).toBeGreaterThan(8);
  });
});

describe('matchYugiohSetCode', () => {
  const read = (...texts: string[]) => parseYugiohSetCode(texts)!;
  const printing = (set: string, number: string) => ({ set, number });
  /** The share of the first of these printings, as identify.ts weighs a score: by 3 in a softmax. */
  const shareOf = (texts: string[], right: [string, string], ...wrong: [string, string][]) => {
    const scores = [right, ...wrong].map(([set, number]) => Math.exp(3 * matchYugiohSetCode(read(...texts), printing(set, number)).score));
    return scores[0]! / scores.reduce((a, b) => a + b);
  };

  it('is surest when set, region and number agree', () => {
    expect(matchYugiohSetCode(read('LOB-EN001'), printing('lob', 'EN001'))).toEqual({ number: 'exact', set: 'exact', score: 1.6 });
  });

  it('tells codes apart that differ only in their letters, by enough to choose', () => {
    expect(shareOf(['LOB-EN001'], ['lob', 'EN001'], ['lob', '001'], ['lob', 'E001'])).toBeGreaterThan(0.9);
    expect(shareOf(['LOB-001'], ['lob', '001'], ['lob', 'EN001'], ['lob', 'E001'])).toBeGreaterThan(0.9);
    expect(shareOf(['SBCB-ENA16'], ['sbcb', 'ENA16'], ['sbcb', 'ENB16'])).toBeGreaterThan(0.9);
    expect(shareOf(['OP19-PT001'], ['op19', 'PT001'], ['op19', 'EN001'])).toBeGreaterThan(0.9);
  });

  it('finds the printing whose code is nearest to a reading with characters wrong or missing', () => {
    // Real readings of Gigantes OP12-EN013 and Dangerous Machine Type-6 (a set code cut at the start).
    expect(shareOf(['OP2-ENOLS'], ['op12', 'EN013'], ['cp04', 'EN015'], ['gftp', 'EN074'])).toBeGreaterThan(0.5);
    expect(shareOf(['OP2-ENOLS'], ['cp04', 'EN015'], ['op12', 'EN013'])).toBeLessThan(0.5);
    expect(shareOf(['ODT-EN09'], ['lodt', 'EN096'], ['mp15', 'EN204'], ['ct07', 'EN003'])).toBeGreaterThan(0.65);
    // Nothing of any of them: no choice.
    expect(shareOf(['TTACIIU'], ['lob', 'EN001'], ['sdy', '006'])).toBeLessThan(0.7);
  });

  it('finds the English printing of a card in another language', () => {
    expect(matchYugiohSetCode(read('LOB-DE001'), printing('lob', 'EN001')).score).toBeGreaterThan(1.4);
    expect(shareOf(['LOB-DE001'], ['lob', 'EN001'], ['lob', 'EN082'])).toBeGreaterThan(0.9);
  });

  it('compares a set alone, for looking up its cards by number', () => {
    expect(matchYugiohSetCode(read('RAO1-EN051'), printing('ra01', '')).set).toBe('close');
    expect(matchYugiohSetCode(read('RA01-EN051'), printing('ra01', '')).set).toBe('exact');
    expect(matchYugiohSetCode(read('OP2-EN013'), printing('op12', '')).set).toBe('conflict');
  });
});
