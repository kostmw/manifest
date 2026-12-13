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
    // Printed in lower case from Sword & Shield on.
    expect(parsePokemonCollectorLine(['G sv4K 020/066 RR'])).toMatchObject({ numbers: ['20'], sets: ['SV4K'], total: '66' });
    expect(parsePokemonCollectorLine(['s12a F 229/172 SAR'])).toMatchObject({ numbers: ['229'], sets: ['S12A'] });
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

  it("takes a set size that fits for the set's code it couldn't read", () => {
    const sizeOnly = parsePokemonCollectorLine(['D 136/189'])!;
    expect(matchPokemonCollector(sizeOnly, { set: 'daa', number: '136', attrs: { total: 189 } })).toEqual({
      number: 'exact',
      set: 'close',
      score: 1.35,
    });
    // A size that differs says nothing: its digits are as easily misread as the number's.
    expect(matchPokemonCollector(sizeOnly, { set: 'rcl', number: '136', attrs: { total: 202 } })).toMatchObject({ set: 'unread' });
    // A code read wrong, with the right size, is a look-alike rather than a conflict.
    expect(matchPokemonCollector(parsePokemonCollectorLine(['JIG EN 185/159'])!, { set: 'jtg', number: '185', attrs: { total: 159 } })).toMatchObject({
      set: 'close',
    });
  });
});

describe('misread italic digits', () => {
  it('tries a number past any secret rare without its first digit', () => {
    expect(parsePokemonCollectorLine(['608974/197'])).toMatchObject({ numbers: ['974', '74'], total: '197' });
    // A secret rare past the set's size is left alone.
    expect(parsePokemonCollectorLine(['SVI EN 258/198'])).toMatchObject({ numbers: ['258'] });
  });

  it('reads a set size past any set with a 7 as a 1', () => {
    expect(parsePokemonCollectorLine(['HGmo 045/759'])).toMatchObject({ numbers: ['45'], total: '159' });
  });
});

describe('pokemonPrintingPrior', () => {
  it('puts Black Star promos after set printings', () => {
    expect(pokemonPrintingPrior({ set: 'svp', number: '85' })).toBeLessThan(0);
    expect(pokemonPrintingPrior({ set: 'svi', number: '86' })).toBe(0);
  });
});
