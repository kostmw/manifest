import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CollectorIndex } from '../../app/src/games/collectorIndex';
import type { IndexManifest, Printing } from '../../app/src/games/types';
import { writeGameIndex, writeManifest } from '../writeIndex';
import { buildNameDictionary, categoryOf, pokemonIndexBuilder, readSnapshot, setCode, tcgdexImages, toPrintings, variantLists, withoutLogo } from './pokemon';

const SAMPLE = 'tests/fixtures/tcgdex-sample.json';

async function printings(): Promise<Printing[]> {
  return toPrintings(await readSnapshot(SAMPLE));
}

const find = (all: Printing[], id: string) => {
  const found = all.find((printing) => printing.id === id);
  if (!found) throw new Error(`No printing ${id}`);
  return found;
};

describe('toPrintings', () => {
  it('keeps what search, exports and the collector line need', async () => {
    expect(find(await printings(), 'en-sv01-086')).toEqual({
      id: 'en-sv01-086',
      name: 'Gardevoir ex',
      set: 'svi',
      setName: 'Scarlet & Violet',
      number: '086',
      finishes: ['holo'],
      lang: 'en',
      image: 'https://assets.tcgdex.net/en/sv/sv01/086/high.webp',
      released: '2023-03-31',
      attrs: { category: 'Pokemon', rarity: 'Double rare', total: 198, series: 'Scarlet & Violet', tcgdex: 'sv01-086' },
    });
  });

  it('lists finishes plain, holo, reverse, from the variant lists', async () => {
    const all = await printings();
    expect(find(all, 'en-swsh3-136').finishes).toEqual(['normal', 'reverse']);
    expect(find(all, 'en-swsh3-20').finishes).toEqual(['holo']);
    // First edition is a stamp, not a finish.
    expect(find(all, 'en-base1-58').finishes).toEqual(['normal']);
  });

  it("falls back to the set's variants, then to plain", async () => {
    const all = await printings();
    expect(find(all, 'en-sve-5').finishes).toEqual(['normal']);
  });

  it('keeps a card without a picture, for search', async () => {
    const card = find(await printings(), 'en-sv01-245');
    expect(card.image).toBeUndefined();
    expect(card.attrs?.rarity).toBe('Special illustration rare');
  });

  it('gives Japanese and Korean printings of the same TCGdex card their own ids', async () => {
    const all = await printings();
    expect(find(all, 'ja-SV1S-020')).toMatchObject({ name: 'ピカチュウ', set: 'sv1s', lang: 'ja', attrs: { category: 'Pokemon' } });
    expect(find(all, 'ko-SV1S-020')).toMatchObject({ name: '피카츄', set: 'sv1s', lang: 'ko', attrs: { category: 'Pokemon' } });
    expect(find(all, 'ja-SV1S-071').attrs?.category).toBe('Trainer');
  });

  it("leaves out Pokémon TCG Pocket, which exists only in an app", async () => {
    expect((await printings()).some((printing) => printing.attrs?.tcgdex === 'A1-001')).toBe(false);
  });

  it('lists English first, each language in release order', async () => {
    const all = await printings();
    expect(all.map((printing) => printing.id)).toEqual([
      'en-base1-58',
      'en-swsh3-136',
      'en-swsh3-20',
      'en-swsh12.5gg-GG44',
      'en-sv01-086',
      'en-sv01-166',
      'en-sv01-245',
      'en-sve-5',
      'en-sv02-185',
      'ja-SV1S-020',
      'ja-SV1S-071',
      'ko-SV1S-020',
    ]);
  });
});

describe('variantLists', () => {
  it("turns every card's variants into lists of the cards with each", () => {
    expect(
      variantLists([
        { id: 'swsh3-20', variants: { normal: false, reverse: false, holo: true } },
        { id: 'swsh3-136', variants: { normal: true, reverse: true, holo: false, firstEdition: false } },
        { id: 'base1-58', variants: { normal: true, firstEdition: true } },
        { id: 'xy-1', variants: null },
        null,
      ]),
    ).toEqual({ firstEdition: ['base1-58'], holo: ['swsh3-20'], normal: ['base1-58', 'swsh3-136'], reverse: ['swsh3-136'] });
  });
});

describe('withoutLogo', () => {
  it('takes off the marks printed as a logo after the name', () => {
    expect(withoutLogo('Dudunsparce ex')).toBe('Dudunsparce');
    expect(withoutLogo('Charizard VMAX')).toBe('Charizard');
    expect(withoutLogo('Mewtwo-EX')).toBe('Mewtwo');
    expect(withoutLogo('Pikachu & Zekrom-GX')).toBe('Pikachu & Zekrom');
    expect(withoutLogo('Gengar LV.X')).toBe('Gengar');
    expect(withoutLogo('Flygon ex δ')).toBe('Flygon');
  });

  it('leaves other names alone', () => {
    expect(withoutLogo('Furret')).toBeNull();
    expect(withoutLogo('Basic Psychic Energy')).toBeNull();
    expect(withoutLogo("Professor's Research")).toBeNull();
    // Too little left to read.
    expect(withoutLogo('Mew ex')).toBe('Mew');
    expect(withoutLogo('Ho ex')).toBeNull();
  });
});

describe('buildNameDictionary', () => {
  it('makes each name without its logo a face of it', () => {
    expect(buildNameDictionary([{ name: 'Dudunsparce ex' }, { name: 'Dudunsparce' }, { name: 'Dudunsparce ex' }, { name: 'Dudunsparce V' }])).toEqual({
      names: ['Dudunsparce', 'Dudunsparce V', 'Dudunsparce ex'],
      faces: { Dudunsparce: ['Dudunsparce V', 'Dudunsparce ex'] },
    });
  });
});

describe('setCode', () => {
  it('uses the printed code, else the TCGdex id', () => {
    expect(setCode({ id: 'sv01', tcgOnline: 'SVI' })).toBe('svi');
    expect(setCode({ id: 'sv01', abbreviation: { official: 'SVI' } })).toBe('svi');
    expect(setCode({ id: 'base1' })).toBe('base1');
    expect(setCode({ id: 'SV1S' })).toBe('sv1s');
  });
});

describe('categoryOf', () => {
  it.each([
    ['Pokemon', 'Pokemon'],
    ['Pokémon', 'Pokemon'],
    ['ポケモン', 'Pokemon'],
    ['トレーナーズ', 'Trainer'],
    ['에너지', 'Energy'],
    ['Something new', 'Something new'],
  ])('%s → %s', (value, category) => {
    expect(categoryOf(value)).toBe(category);
  });
});

describe('tcgdexImages', () => {
  it('fingerprints the small JPEG of the picture the index stores', () => {
    expect(tcgdexImages.url('https://assets.tcgdex.net/en/sv/sv01/086/high.webp')).toBe('https://assets.tcgdex.net/en/sv/sv01/086/low.jpg');
  });
});

describe('the Pokémon index', () => {
  let dir = '';
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it('builds from a snapshot and sits beside Magic in the manifest', async () => {
    dir = await mkdtemp(join(tmpdir(), 'pokemon-index-'));
    const data = await pokemonIndexBuilder.buildIndex({ sourceFile: SAMPLE, cacheDir: dir });
    expect(data.source).toEqual({ name: 'TCGdex', updatedAt: 'local file' });
    expect(data.names.names).toContain('Gardevoir ex');
    expect(data.names.names).toContain('피카츄');

    const index = await writeGameIndex('pokemon', data, pokemonIndexBuilder, dir);
    expect(index.shards).toHaveLength(64);
    expect(index.counts).toEqual({ names: 11, printings: 12 });

    await writeManifest(dir, { mtg: { ...index, source: { name: 'Scryfall', updatedAt: 'x' } } }, 'a');
    const manifest = await writeManifest(dir, { pokemon: index }, 'b');
    expect(Object.keys(manifest.games).sort()).toEqual(['mtg', 'pokemon']);
    expect((JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')) as IndexManifest).games.pokemon?.counts.printings).toBe(12);

    const collectors = new CollectorIndex(JSON.parse(await readFile(join(dir, 'collectors.pokemon.json'), 'utf8')), data.names.names);
    expect(collectors.lookup('SVI', '086')).toEqual(['Gardevoir ex']);
    expect(collectors.lookup('pal', '185')).toEqual(['Iono']);
    expect(collectors.lookup('sv1s', '20').sort()).toEqual(['ピカチュウ', '피카츄']);
  });
});
