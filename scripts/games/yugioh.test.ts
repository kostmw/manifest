import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Catalog } from '../../app/src/games/catalog';
import { CollectorIndex } from '../../app/src/games/collectorIndex';
import type { IndexManifest, Printing } from '../../app/src/games/types';
import { fileIndexSource } from '../../tests/eval/indexSource';
import { writeGameIndex, writeManifest } from '../writeIndex';
import { finishOf, readSnapshot, splitCode, toArtworks, toPrintings, toSnapshot, yugiohIndexBuilder } from './yugioh';

const SAMPLE = 'tests/fixtures/ygoprodeck-sample.json';
const printings = async () => toPrintings(await readSnapshot(SAMPLE));
const byCode = (all: Printing[], code: string) => all.filter((printing) => printing.code === code);

describe('toPrintings', () => {
  it('keeps what search, exports and the set code need', async () => {
    expect(byCode(await printings(), 'LOB-EN005')).toEqual([
      {
        id: '46986414-LOB-EN005',
        name: 'Dark Magician',
        set: 'lob',
        setName: 'Legend of Blue Eyes White Dragon',
        number: 'EN005',
        code: 'LOB-EN005',
        finishes: ['ultra-rare'],
        lang: 'en',
        image: 'pictures/yugioh/46986414.webp',
        released: '2002-03-08',
        attrs: { passcode: '46986414', type: 'Normal Monster', race: 'Spellcaster', attribute: 'DARK', level: 7, atk: 2500, def: 2100 },
      },
    ]);
  });

  it('makes the rarities of one code its finishes, lowest first', async () => {
    const [card, ...others] = byCode(await printings(), 'RA01-EN008');
    expect(others).toEqual([]);
    expect(card!.finishes).toEqual([
      'super-rare',
      'ultra-rare',
      'secret-rare',
      'platinum-secret-rare',
      'ultimate-rare',
      'collectors-rare',
      'quarter-century-secret-rare',
    ]);
  });

  it('says so when the data has no rarity', async () => {
    expect(byCode(await printings(), 'L5DD-ENC09')[0]!.finishes).toEqual(['rarity-not-listed']);
    expect(['New', '2', '', 'European & Oceanian debut'].map(finishOf)).toEqual(Array(4).fill('rarity-not-listed'));
    expect(['PLatinum Secret Rare', 'Starfoil', "Collector's Rare"].map(finishOf)).toEqual(['platinum-secret-rare', 'starfoil-rare', 'collectors-rare']);
  });

  it('lists a promo once when it is under its series and its own year', async () => {
    expect(byCode(await printings(), 'LART-EN014').map((p) => p.setName)).toEqual(['The Lost Art Promotion N']);
  });

  it('keeps Portuguese tournament packs apart', async () => {
    const all = await printings();
    expect(byCode(all, 'OP12-PT003')[0]!.lang).toBe('pt');
    expect(byCode(all, 'OP12-EN003')[0]!.lang).toBe('en');
  });

  it('leaves out a code that is none, and says how many', async () => {
    const messages: string[] = [];
    const all = toPrintings(await readSnapshot(SAMPLE), (message) => messages.push(message));
    expect(all.filter((printing) => printing.name === 'Dark Hole').map((printing) => printing.code)).toEqual(['LOB-EN052']);
    expect(messages).toEqual(["1 set codes aren't SET-NUMBER and were left out"]);
  });

  it('gives a set reprinted under its old codes a second printing, in release order', () => {
    const snapshot = {
      fetchedAt: '',
      released: { Old: '2002-03-08', 'Old (25th Anniversary Edition)': '2023-04-20' },
      cards: [
        {
          id: 1,
          name: 'A',
          type: 'Spell Card',
          sets: [
            ['Old (25th Anniversary Edition)', 'LOB-EN001', 'Ultra Rare'],
            ['Old', 'LOB-EN001', 'Ultra Rare'],
          ] as [string, string, string][],
          images: [1],
        },
      ],
    };
    expect(toPrintings(snapshot).map(({ id, setName }) => [id, setName])).toEqual([
      ['1-LOB-EN001', 'Old'],
      ['1-LOB-EN001-2', 'Old (25th Anniversary Edition)'],
    ]);
  });
});

describe('toSnapshot', () => {
  it('keeps cards with an English set, names unescaped', () => {
    const snapshot = toSnapshot(
      [
        {
          id: 54656950,
          name: 'Anchorbolt Hedgehog',
          type: 'Effect Monster',
          atk: 800,
          def: 800,
          level: 2,
          card_sets: [{ set_name: 'Legendary 5D&apos;s Decks', set_code: 'L5DD-ENY02', set_rarity: 'New' }],
          card_images: [{ id: 54656950 }],
        },
        { id: 1, name: 'Only in Japan', type: 'Effect Monster' },
        { id: 2, name: 'Linked', type: 'Link Monster', atk: 1, def: null, level: null, linkval: 3, card_sets: [{ set_name: 'X', set_code: 'X-EN001', set_rarity: 'Rare' }] },
      ],
      [
        { set_name: 'Legendary 5D&apos;s Decks', set_code: 'L5DD', tcg_date: '2025-11-06' },
        { set_name: 'No date', set_code: 'ND', tcg_date: '0000-00-00' },
      ],
      'now',
    );
    expect(snapshot.released).toEqual({ "Legendary 5D's Decks": '2025-11-06' });
    expect(snapshot.cards.map((card) => card.name)).toEqual(['Anchorbolt Hedgehog', 'Linked']);
    expect(snapshot.cards[0]!.sets).toEqual([["Legendary 5D's Decks", 'L5DD-ENY02', 'New']]);
    expect(snapshot.cards[1]).toMatchObject({ level: 3, images: [] });
  });
});

describe('splitCode', () => {
  it('splits at the hyphen', () => {
    expect(splitCode('LOB-EN001')).toEqual({ set: 'lob', number: 'EN001' });
    expect(splitCode('DB49')).toBeNull();
    expect(splitCode('MF03-EN0??')).toBeNull();
  });
});

describe('writing the Yu-Gi-Oh! index', () => {
  const dirs: string[] = [];
  afterEach(async () => {
    await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
  });

  it("compares each printing with every artwork of its card, and finds cards by set code", async () => {
    const out = await mkdtemp(join(tmpdir(), 'yugioh-index-'));
    dirs.push(out);
    const data = await yugiohIndexBuilder.buildIndex({ sourceFile: SAMPLE, cacheDir: out, log: () => {} });
    // A made-up fingerprint per artwork: its place in the list.
    const artworks = toArtworks(await readSnapshot(SAMPLE));
    const byId = new Map(artworks.map((artwork, i) => [artwork.id, new Uint8Array(16).fill(i + 1)]));
    const index = await writeGameIndex('yugioh', data, yugiohIndexBuilder, out, { version: 1, rowBytes: 16, imageSize: 'small', byId });
    await writeManifest(out, { yugioh: index }, '2026-12-27T00:00:00.000Z');
    expect((JSON.parse(await readFile(join(out, 'manifest.json'), 'utf8')) as IndexManifest).games.yugioh?.artworksByName).toBe(true);

    const catalog = new Catalog(fileIndexSource(out, 'yugioh'), 1);
    const dragon = await catalog.printings('Odd-Eyes Pendulum Dragon');
    expect(dragon.map((entry) => entry.printing.code)).toEqual(['YS16-EN008', 'DUEA-EN004']);
    // Two printings hold two of its three artworks, and both are compared with both.
    const first = artworks.findIndex((artwork) => artwork.name === 'Odd-Eyes Pendulum Dragon') + 1;
    for (const { fingerprint } of dragon) expect([...new Uint8Array(fingerprint!.slice().buffer)].filter((_, i) => i % 16 === 0).sort()).toEqual([first, first + 1]);

    const collectors = new CollectorIndex(JSON.parse(await readFile(join(out, 'collectors.yugioh.json'), 'utf8')), data.names.names);
    expect(collectors.lookup('duea', '4')).toEqual(['Odd-Eyes Pendulum Dragon']);
  });
});
