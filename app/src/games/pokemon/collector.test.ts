import { describe, expect, it } from 'vitest';
import { matchPokemonCollector, parsePokemonCollectorLine, pokemonPrintingPrior } from './collector';

describe('parsePokemonCollectorLine', () => {
  it('reads a Scarlet & Violet line: mark, set code, language, number and size', () => {
    expect(parsePokemonCollectorLine(['G SVI EN 086/198'])).toEqual({
      numbers: ['86'],
      sets: ['SVI'],
      total: '198',
      lang: 'en',
      text: 'G SVI EN 086/198',
    });
  });

  it('reads the number under the illustrator, whose name is no set code', () => {
    expect(parsePokemonCollectorLine(['Illus. Mitsuhiro Arita', 'G PAL EN 185 / 193'])).toMatchObject({
      numbers: ['185'],
      sets: ['PAL'],
      total: '193',
    });
  });

  it('reads a Sword & Shield line, which prints a symbol for the set', () => {
    expect(parsePokemonCollectorLine(['D 136/189'])).toEqual({ numbers: ['136'], sets: [], total: '189', text: 'D 136/189' });
  });

  it('reads Japanese set codes', () => {
    expect(parsePokemonCollectorLine(['SV1S 020/078'])).toMatchObject({ numbers: ['20'], sets: ['SV1S'], total: '78' });
    expect(parsePokemonCollectorLine(['SV2a 165/165'])).toMatchObject({ numbers: ['165'], sets: ['SV2A'] });
  });

  it('reads gallery numbers by their digits, as the collector index keys them', () => {
    expect(parsePokemonCollectorLine(['TG01/TG30'])).toMatchObject({ numbers: ['1'], total: '30' });
    expect(parsePokemonCollectorLine(['CRZ GG44/GG70'])).toMatchObject({ numbers: ['44'], sets: ['CRZ'] });
  });

  it('reads promo numbers', () => {
    expect(parsePokemonCollectorLine(['SWSH284'])).toMatchObject({ numbers: ['284'] });
    expect(parsePokemonCollectorLine(['SVP EN 085'])).toMatchObject({ numbers: ['85'], sets: ['SVP'], lang: 'en' });
  });

  it('takes a lone number as a loose guess', () => {
    expect(parsePokemonCollectorLine(['ab 63'])).toMatchObject({ numbers: ['63'], looseNumbers: true });
  });

  it('gives nothing for nothing', () => {
    expect(parsePokemonCollectorLine([''])).toBeNull();
    expect(parsePokemonCollectorLine(['Illus. kawayoo'])).toBeNull();
  });
});

describe('matchPokemonCollector', () => {
  const reading = parsePokemonCollectorLine(['G SVI EN 086/198'])!;

  it('scores set and number', () => {
    expect(matchPokemonCollector(reading, { set: 'svi', number: '086' })).toEqual({ number: 'exact', set: 'exact', score: 1.6 });
    expect(matchPokemonCollector(reading, { set: 'svi', number: '245' })).toMatchObject({ number: 'conflict', set: 'exact' });
    expect(matchPokemonCollector(reading, { set: 'pal', number: '86' })).toMatchObject({ number: 'exact', set: 'conflict' });
  });

  it('says nothing of a set it read no code for', () => {
    expect(matchPokemonCollector(parsePokemonCollectorLine(['D 136/189'])!, { set: 'daa', number: '136' })).toEqual({
      number: 'exact',
      set: 'unread',
      score: 1,
    });
  });
});

describe('pokemonPrintingPrior', () => {
  it('puts Black Star promos after set printings', () => {
    expect(pokemonPrintingPrior({ set: 'svp', number: '85' })).toBeLessThan(0);
    expect(pokemonPrintingPrior({ set: 'svi', number: '86' })).toBe(0);
  });
});
