/**
 * The Pokémon index, from TCGdex (https://tcgdex.dev): an open card database
 * (MIT) that needs no key and covers many languages. The owner wants English,
 * Japanese and Korean cards (2026-12-12).
 *
 * TCGdex has no bulk file, so the build reads its API, politely and only in
 * lists: per language, the set list, each set (its cards, release date,
 * printed code and size), the category and rarity lists (each names every
 * card of that kind), and every card's variants in one GraphQL query (the
 * REST variant lists come back empty). That is a few hundred requests a
 * language instead of one per card. The answers are kept as one snapshot,
 * `tcgdex-<date>.json.gz` in the cache directory, which `--source` reads back
 * (tests/fixtures/tcgdex-sample.json is one).
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { NameDictionary, Printing } from '../../app/src/games/types';
import { IMAGE_HEADERS, type IndexImageSource } from '../cardImages';
import { PoliteFetcher } from '../politeFetch';
import type { BuildOptions, BuiltGameData, GameIndexBuilder } from './types';

const API = 'https://api.tcgdex.net/v2';
const API_HEADERS = {
  'User-Agent': 'ManifestIndexBuilder/0.1 (+https://github.com/kostmw/manifest)',
  Accept: 'application/json',
};

/** The languages indexed, in the order their printings are listed. */
export const POKEMON_LANGUAGES = ['en', 'ja', 'ko'] as const;

export interface TcgdexCardBrief {
  id: string;
  localId: string;
  name: string;
  /** Without size and extension: append `/high.webp`, `/low.jpg`… */
  image?: string;
}

export interface TcgdexVariants {
  normal?: boolean;
  reverse?: boolean;
  holo?: boolean;
  firstEdition?: boolean;
  /** A "W" promo stamp (old Wizards promos). */
  wPromo?: boolean;
}

export interface TcgdexSet {
  id: string;
  name: string;
  serie?: { id: string; name: string };
  /** The code Pokémon TCG Online and Live use, which recent cards print. */
  tcgOnline?: string;
  abbreviation?: { official?: string };
  releaseDate?: string;
  cardCount?: { total?: number; official?: number };
  /** Variants every card of the set has, unless the card says otherwise. */
  variants?: TcgdexVariants;
  cards: TcgdexCardBrief[];
}

/** One language's answers. Each list maps a value (a category, variant or rarity) to the ids of the cards with it. */
export interface TcgdexLanguageData {
  sets: TcgdexSet[];
  categories: Record<string, string[]>;
  variants: Record<string, string[]>;
  rarities: Record<string, string[]>;
}

export interface TcgdexSnapshot {
  fetchedAt: string;
  languages: Partial<Record<string, TcgdexLanguageData>>;
}

/** TCGdex names categories in the card's language; exports group by the English ones. */
const CATEGORIES: Readonly<Record<string, string>> = {
  pokemon: 'Pokemon',
  pokémon: 'Pokemon',
  trainer: 'Trainer',
  energy: 'Energy',
  ポケモン: 'Pokemon',
  トレーナーズ: 'Trainer',
  トレーナー: 'Trainer',
  エネルギー: 'Energy',
  포켓몬: 'Pokemon',
  트레이너스: 'Trainer',
  트레이너: 'Trainer',
  에너지: 'Energy',
};

export function categoryOf(value: string): string {
  return CATEGORIES[value.trim().toLowerCase()] ?? value;
}

/** Finishes in the order offered: the plain card, a holo picture, then reverse holo. */
const FINISH_OF_VARIANT: Readonly<Record<string, string>> = { normal: 'normal', holo: 'holo', reverse: 'reverse' };
const FINISH_ORDER = ['normal', 'holo', 'reverse'];

function finishesOf(variants: readonly string[], set: TcgdexSet): string[] {
  const found = new Set(variants.map((variant) => FINISH_OF_VARIANT[variant]).filter((finish) => finish !== undefined));
  if (found.size === 0 && set.variants) {
    for (const [variant, has] of Object.entries(set.variants)) {
      const finish = FINISH_OF_VARIANT[variant];
      if (has && finish) found.add(finish);
    }
  }
  if (found.size === 0) found.add('normal');
  return FINISH_ORDER.filter((finish) => found.has(finish));
}

/**
 * The set's code as the app keys it, lower case: the code recent cards print
 * ("SVI" for Scarlet & Violet), or TCGdex's own id where there is none (older
 * English sets; Japanese and Korean sets, whose ids are their printed codes).
 */
export function setCode(set: Pick<TcgdexSet, 'id' | 'tcgOnline' | 'abbreviation'>): string {
  return (set.tcgOnline ?? set.abbreviation?.official ?? set.id).trim().toLowerCase();
}

/** Inverts the value → ids lists into id → values. */
function valuesById(lists: Record<string, string[]>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [value, ids] of Object.entries(lists)) {
    for (const id of ids) {
      const values = out.get(id) ?? [];
      values.push(value);
      out.set(id, values);
    }
  }
  return out;
}

/** Series that exist only in an app (Pokémon TCG Pocket), so there is no card to scan. */
const DIGITAL_SERIES = new Set(['tcgp']);

const bySetOrder = (a: TcgdexSet, b: TcgdexSet) => (a.releaseDate ?? '').localeCompare(b.releaseDate ?? '') || a.id.localeCompare(b.id);

/** Every card of the snapshot as a printing, English first. */
export function toPrintings(snapshot: TcgdexSnapshot): Printing[] {
  const printings: Printing[] = [];
  for (const lang of POKEMON_LANGUAGES) {
    const data = snapshot.languages[lang];
    if (!data) continue;
    const categories = valuesById(data.categories);
    const variants = valuesById(data.variants);
    const rarities = valuesById(data.rarities);
    for (const set of [...data.sets].sort(bySetOrder)) {
      if (DIGITAL_SERIES.has(set.serie?.id ?? '')) continue;
      const code = setCode(set);
      for (const card of set.cards) {
        const name = card.name?.trim();
        if (!name || !card.localId) continue;
        const attrs: NonNullable<Printing['attrs']> = {};
        const category = categories.get(card.id)?.[0];
        if (category) attrs.category = categoryOf(category);
        const rarity = rarities.get(card.id)?.[0];
        if (rarity) attrs.rarity = rarity;
        if (set.cardCount?.official) attrs.total = set.cardCount.official;
        if (set.serie?.name) attrs.series = set.serie.name;
        attrs.tcgdex = card.id;
        printings.push({
          // TCGdex ids repeat across languages (a Japanese set and its Korean release).
          id: `${lang}-${card.id}`,
          name,
          set: code,
          setName: set.name,
          number: card.localId,
          finishes: finishesOf(variants.get(card.id) ?? [], set),
          lang,
          ...(card.image ? { image: `${card.image}/high.webp` } : {}),
          ...(set.releaseDate ? { released: set.releaseDate } : {}),
          attrs,
        });
      }
    }
  }
  return printings;
}

/**
 * Marks printed as a logo after the Pokémon's name ("Dudunsparce ex",
 * "Charizard VMAX", "Mewtwo-EX", "Dialga G"): OCR reads the name in letters
 * and the logo as junk, if at all.
 */
const LOGO_SUFFIX = /(?:[ -](?:ex|Ex|EX|GX|V|VMAX|VSTAR|V-UNION|BREAK|LV\.X|LEGEND|Prime|G|GL|E4|FB|C|δ|☆|◇))+$/u;

/** A name without its logo, or null when it has none (or would be too short without it). */
export function withoutLogo(name: string): string | null {
  const base = name.replace(LOGO_SUFFIX, '').trim();
  return base !== name && base.replace(/[^\p{L}]/gu, '').length >= 3 ? base : null;
}

/**
 * Every name, and each name's spelling without its logo as a face of it
 * (`faces`: the same mechanism as a Magic card's faces), so a title read as
 * "Dudunsparce" finds Dudunsparce and Dudunsparce ex alike, and the artwork
 * tells them apart.
 */
export function buildNameDictionary(printings: readonly Pick<Printing, 'name'>[]): NameDictionary {
  const names = [...new Set(printings.map((printing) => printing.name))].sort();
  const faces: Record<string, string[]> = {};
  for (const name of names) {
    const base = withoutLogo(name);
    if (base) (faces[base] ??= []).push(name);
  }
  return { names, faces };
}

/** Only the fields the index uses, so the snapshot stays small. */
function slimSet(set: TcgdexSet): TcgdexSet {
  return {
    id: set.id,
    name: set.name,
    ...(set.serie ? { serie: { id: set.serie.id, name: set.serie.name } } : {}),
    ...(set.tcgOnline ? { tcgOnline: set.tcgOnline } : {}),
    ...(set.abbreviation?.official ? { abbreviation: { official: set.abbreviation.official } } : {}),
    ...(set.releaseDate ? { releaseDate: set.releaseDate } : {}),
    ...(set.cardCount ? { cardCount: { total: set.cardCount.total, official: set.cardCount.official } } : {}),
    ...(set.variants ? { variants: set.variants } : {}),
    cards: (set.cards ?? []).map((card) => ({
      id: card.id,
      localId: card.localId,
      name: card.name,
      ...(card.image ? { image: card.image } : {}),
    })),
  };
}

function sortedRecord(entries: [string, string[]][]): Record<string, string[]> {
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** Every value of a list endpoint (`/categories`, `/rarities`) with the ids of its cards. */
async function fetchLists(fetcher: PoliteFetcher, url: string): Promise<Record<string, string[]>> {
  const values = (await fetcher.json<string[]>(url)) ?? [];
  const entries = await Promise.all(
    values.map(async (value): Promise<[string, string[]]> => {
      const found = await fetcher.json<{ cards?: TcgdexCardBrief[] }>(`${url}/${encodeURIComponent(value)}`);
      return [value, (found?.cards ?? []).map((card) => card.id).sort()];
    }),
  );
  return sortedRecord(entries);
}

/**
 * Every card's variants in the language, as variant → card ids like the other
 * lists. REST's `/variants/<name>` lists are empty, and a card at a time would
 * be tens of thousands of requests; one GraphQL query answers for them all.
 */
async function fetchVariants(fetcher: PoliteFetcher, lang: string): Promise<Record<string, string[]>> {
  const query = `{ cards @locale(lang: "${lang}") { id variants { normal reverse holo firstEdition wPromo } } }`;
  const answer = await fetcher.json<{ data?: { cards?: ({ id: string; variants?: TcgdexVariants | null } | null)[] | null }; errors?: { message: string }[] }>(
    `${API}/graphql`,
    JSON.stringify({ query }),
  );
  const cards = answer?.data?.cards;
  if (!cards || answer?.errors?.length) throw new Error(`TCGdex ${lang} variants: ${answer?.errors?.[0]?.message ?? 'no answer'}`);
  return variantLists(cards);
}

/** Cards with their variants → variant → ids of the cards that have it. */
export function variantLists(cards: readonly ({ id: string; variants?: TcgdexVariants | null } | null)[]): Record<string, string[]> {
  const lists = new Map<string, string[]>();
  for (const card of cards) {
    if (!card) continue;
    for (const [variant, has] of Object.entries(card.variants ?? {})) {
      if (!has) continue;
      const ids = lists.get(variant) ?? [];
      ids.push(card.id);
      lists.set(variant, ids);
    }
  }
  return sortedRecord([...lists].map(([variant, ids]): [string, string[]] => [variant, ids.sort()]));
}

async function fetchLanguage(fetcher: PoliteFetcher, lang: string, log: (message: string) => void): Promise<TcgdexLanguageData> {
  const base = `${API}/${lang}`;
  const list = (await fetcher.json<{ id: string }[]>(`${base}/sets`)) ?? [];
  const sets = (
    await Promise.all(list.map((brief) => fetcher.json<TcgdexSet>(`${base}/sets/${encodeURIComponent(brief.id)}`)))
  ).filter((set): set is TcgdexSet => set !== null);
  const [categories, variants, rarities] = [
    await fetchLists(fetcher, `${base}/categories`),
    await fetchVariants(fetcher, lang),
    await fetchLists(fetcher, `${base}/rarities`),
  ];
  const cards = sets.reduce((sum, set) => sum + (set.cards?.length ?? 0), 0);
  log(`TCGdex ${lang}: ${sets.length} sets, ${cards} cards`);
  return { sets: sets.map(slimSet).sort(bySetOrder), categories, variants, rarities };
}

/** One snapshot a day: a second build the same day (the deploy's fallback, a local run) reads it back. */
async function fetchSnapshot(cacheDir: string, log: (message: string) => void): Promise<{ path: string; snapshot: TcgdexSnapshot }> {
  await mkdir(cacheDir, { recursive: true });
  const path = join(cacheDir, `tcgdex-${new Date().toISOString().slice(0, 10)}.json.gz`);
  if (existsSync(path)) return { path, snapshot: await readSnapshot(path) };

  // TCGdex publishes no rate limit and asks only that answers be cached; ten requests a second at most.
  const fetcher = new PoliteFetcher({ headers: API_HEADERS, minGapMs: 100, concurrency: 4 });
  const snapshot: TcgdexSnapshot = { fetchedAt: new Date().toISOString(), languages: {} };
  for (const lang of POKEMON_LANGUAGES) snapshot.languages[lang] = await fetchLanguage(fetcher, lang, log);
  await writeFile(`${path}.partial`, gzipSync(JSON.stringify(snapshot)));
  await rename(`${path}.partial`, path);
  return { path, snapshot };
}

export async function readSnapshot(path: string): Promise<TcgdexSnapshot> {
  const bytes = await readFile(path);
  return JSON.parse((path.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8')) as TcgdexSnapshot;
}

async function buildIndex(options: BuildOptions): Promise<BuiltGameData> {
  const log = options.log ?? console.log;
  const snapshot = options.sourceFile ? await readSnapshot(options.sourceFile) : (await fetchSnapshot(options.cacheDir, log)).snapshot;
  const printings = toPrintings(snapshot);
  if (printings.length === 0) throw new Error('TCGdex returned no cards');
  return {
    source: { name: 'TCGdex', updatedAt: options.sourceFile ? 'local file' : snapshot.fetchedAt },
    printings,
    names: buildNameDictionary(printings),
  };
}

/**
 * TCGdex pictures for fingerprints: `low` is 245×337, JPEG on a black
 * background (`high` is 600×825; WebP and PNG are transparent). TCGdex
 * pictures carry no version, so a fingerprint is made once per card.
 */
export const tcgdexImages: IndexImageSource = {
  url: (image) => image.replace(/\/high\.webp$/, '/low.jpg'),
  version: () => '1',
  fetcher: () => new PoliteFetcher({ headers: IMAGE_HEADERS, minGapMs: 100, concurrency: 4 }),
};

export const pokemonIndexBuilder: GameIndexBuilder = {
  id: 'pokemon',
  // Tens of thousands of printings in three languages: about a fifth of Magic's.
  shardCount: 64,
  // English cards print their set's code from Scarlet & Violet on; Japanese and Korean ones long before.
  // Which older cards are worth a set-code lookup is for the recognition work: for now all of them.
  collectorsSince: '',
  images: tcgdexImages,
  buildIndex,
};
