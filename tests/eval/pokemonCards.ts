/**
 * The Pokémon eval cards: a fixed, stratified sample of printings with a
 * picture from a TCGdex snapshot (`.cache/bulk/tcgdex-<date>.json.gz`, which
 * `npm run index:build` saves). As for Magic, the choice depends only on the
 * printings' ids and the seed, so the same snapshot always gives the same set.
 *
 * Korean cards have no pictures on TCGdex, so none can be rendered; Japanese
 * cards stand for both (Korean releases reuse the Japanese sets' artwork).
 */
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Printing } from '../../app/src/games/types';
import { readSnapshot, toPrintings } from '../../scripts/games/pokemon';
import { sampleKey, type EvalCard, type PhoneCard } from './selectCards';

/** The newest TCGdex snapshot in the bulk cache, or null. */
export function latestTcgdexSnapshot(cacheDir = '.cache/bulk'): string | null {
  if (!existsSync(cacheDir)) return null;
  const files = readdirSync(cacheDir)
    .filter((name) => /^tcgdex-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(name))
    .sort();
  return files.length ? join(cacheDir, files.at(-1)!) : null;
}

const MODERN_SERIES = ['Scarlet & Violet', 'Mega Evolution'];
const FULL_ART_RARITIES = ['Illustration rare', 'Special illustration rare', 'Ultra Rare', 'Hyper rare', 'Mega Hyper Rare', 'Mega Attack Rare'];
const OLDER_SERIES = ['Sun & Moon', 'XY', 'Black & White'];

interface PokemonStratum {
  id: string;
  count: number;
  tags: string[];
  test: (printing: Printing) => boolean;
}

const series = (printing: Printing) => String(printing.attrs?.series ?? '');
const category = (printing: Printing) => String(printing.attrs?.category ?? '');
const rarity = (printing: Printing) => String(printing.attrs?.rarity ?? '');
const isModern = (printing: Printing) => printing.lang === 'en' && MODERN_SERIES.includes(series(printing));

/** A printing falls into the first stratum it matches. `modern` and `clean` together are the goal subset, as for Magic. */
export const POKEMON_STRATA: readonly PokemonStratum[] = [
  {
    id: 'full-art',
    count: 25,
    tags: ['full-art'],
    test: (p) => isModern(p) && FULL_ART_RARITIES.includes(rarity(p)),
  },
  { id: 'energy', count: 10, tags: ['energy'], test: (p) => p.lang === 'en' && category(p) === 'Energy' },
  { id: 'modern', count: 80, tags: ['modern'], test: (p) => isModern(p) && category(p) === 'Pokemon' },
  { id: 'trainer', count: 20, tags: ['modern', 'trainer'], test: (p) => isModern(p) && category(p) === 'Trainer' },
  { id: 'swsh', count: 30, tags: ['swsh'], test: (p) => p.lang === 'en' && series(p) === 'Sword & Shield' },
  { id: 'older', count: 20, tags: ['older'], test: (p) => p.lang === 'en' && OLDER_SERIES.includes(series(p)) },
  {
    id: 'vintage',
    count: 15,
    tags: ['old-frame'],
    test: (p) => p.lang === 'en' && (p.released ?? '9999') < '2011-01-01' && !series(p).includes("McDonald's"),
  },
  { id: 'japanese', count: 40, tags: ['non-english', 'japanese'], test: (p) => p.lang === 'ja' },
];

/** TCGdex's large JPEG (600×825); the index keeps `high.webp`, which jpeg-js can't read. */
const jpegOf = (image: string) => image.replace(/\/high\.webp$/, '/high.jpg');

function toEvalCard(printing: Printing, stratum: PokemonStratum): EvalCard {
  return {
    id: printing.id,
    name: printing.name,
    set: printing.set,
    number: printing.number,
    lang: printing.lang,
    layout: 'normal',
    frame: series(printing),
    image: jpegOf(printing.image!),
    stratum: stratum.id,
    tags: [...stratum.tags, ...(printing.lang === 'ja' && MODERN_SERIES_JA.test(series(printing)) ? ['japanese-modern'] : [])],
  };
}

/** Japanese series names of the Scarlet & Violet and Mega eras. */
const MODERN_SERIES_JA = /スカーレット|MEGA/;

export function classifyPokemon(printing: Printing): PokemonStratum | null {
  if (!printing.image) return null;
  return POKEMON_STRATA.find((stratum) => stratum.test(printing)) ?? null;
}

export async function selectPokemonCards(snapshotPath: string, seed = 'manifest-pokemon-eval-1'): Promise<EvalCard[]> {
  const pools = new Map<string, { key: number; card: EvalCard }[]>();
  for (const printing of toPrintings(await readSnapshot(snapshotPath))) {
    const stratum = classifyPokemon(printing);
    if (!stratum) continue;
    const pool = pools.get(stratum.id) ?? [];
    pool.push({ key: sampleKey(seed, printing.id), card: toEvalCard(printing, stratum) });
    pools.set(stratum.id, pool);
  }
  return POKEMON_STRATA.flatMap((stratum) =>
    (pools.get(stratum.id) ?? [])
      .sort((a, b) => a.key - b.key)
      .slice(0, stratum.count)
      .map((entry) => entry.card),
  );
}

/** How many of each stratum the `phone` set reuses (the first ones, so it is a fixed subset). */
const PHONE_STRATA: Record<string, number> = { modern: 40, 'full-art': 15, trainer: 10, swsh: 15, japanese: 20 };

/** The `phone` set's Pokémon cards; full-art cards are rendered with a foil sheen, as they are printed. */
export async function selectPokemonPhoneCards(snapshotPath: string): Promise<PhoneCard[]> {
  const chosen: PhoneCard[] = [];
  for (const card of await selectPokemonCards(snapshotPath)) {
    const taken = chosen.filter((c) => c.stratum === card.stratum).length;
    if (taken >= (PHONE_STRATA[card.stratum] ?? 0)) continue;
    chosen.push({ ...card, foil: card.stratum === 'full-art' });
  }
  return chosen;
}
