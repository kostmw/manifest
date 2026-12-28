/**
 * The Yu-Gi-Oh! index, from YGOPRODeck's card database
 * (https://ygoprodeck.com/api-guide/), which needs no key. One request
 * returns every card with its sets and rarities, a second the sets' release
 * dates. The API allows 20 requests a second and blocks an address for an
 * hour above that; it asks that pictures be downloaded once and served from
 * one's own site, never linked to (see scripts/pictures.ts).
 *
 * The answers are kept as one slim snapshot a day,
 * `ygoprodeck-<date>.json.gz` in the cache directory, which `--source` reads
 * back (tests/fixtures/ygoprodeck-sample.json is one).
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import type { Printing } from '../../app/src/games/types';
import { byRarity, isKnownRarity, rarityCode, UNLISTED_RARITY } from '../../app/src/games/yugioh/rarities';
import type { IndexImageSource } from '../cardImages';
import { pictureFile } from '../pictures';
import { PoliteFetcher } from '../politeFetch';
import type { Artwork, BuildOptions, BuiltGameData, GameIndexBuilder } from './types';

const API = 'https://db.ygoprodeck.com/api/v7';
const IMAGES = 'https://images.ygoprodeck.com/images';
/** YGOPRODeck asks clients for no name or address, so this gives a plain one. */
const USER_AGENT = 'CardIndexBuilder/0.1';

/** One card of `cardinfo.php`, the fields used here. */
export interface YgoprodeckCard {
  /** The passcode printed at the bottom left. */
  id: number;
  name: string;
  /** "Effect Monster", "Synchro Tuner Effect Monster", "Spell Card", "Token", "Skill Card"… */
  type: string;
  race?: string;
  attribute?: string;
  atk?: number | null;
  def?: number | null;
  /** Level or Rank. */
  level?: number | null;
  linkval?: number | null;
  card_sets?: { set_name: string; set_code: string; set_rarity: string }[];
  /** The card's artworks, the first one its own; the ids are the pictures' file names. */
  card_images?: { id: number }[];
}

/** One set of `cardsets.php`. */
export interface YgoprodeckSet {
  set_name: string;
  set_code: string;
  tcg_date?: string;
}

export interface SnapshotCard {
  id: number;
  name: string;
  type: string;
  race?: string;
  attribute?: string;
  atk?: number;
  def?: number;
  level?: number;
  /** [set name, set code, rarity], one per rarity a code comes in. */
  sets: [string, string, string][];
  images: number[];
}

export interface YgoprodeckSnapshot {
  fetchedAt: string;
  /** Set name → TCG release date. */
  released: Record<string, string>;
  cards: SnapshotCard[];
}

/** The API escapes some names twice ("Legendary 5D&apos;s Decks"). */
const plainText = (text: string) =>
  text
    .replace(/&apos;|&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .trim();

/** Only what the index uses. Cards without an English set can't be told apart by a code, or bought: they are left out. */
export function toSnapshot(cards: readonly YgoprodeckCard[], sets: readonly YgoprodeckSet[], fetchedAt: string): YgoprodeckSnapshot {
  return {
    fetchedAt,
    released: Object.fromEntries(sets.filter((set) => /^[12]\d{3}-\d\d-\d\d$/.test(set.tcg_date ?? '')).map((set) => [plainText(set.set_name), set.tcg_date!])),
    cards: cards
      .filter((card) => card.card_sets?.length)
      .map((card) => ({
        id: card.id,
        name: plainText(card.name),
        type: card.type,
        ...(card.race ? { race: card.race } : {}),
        ...(card.attribute ? { attribute: card.attribute } : {}),
        ...(typeof card.atk === 'number' ? { atk: card.atk } : {}),
        ...(typeof card.def === 'number' ? { def: card.def } : {}),
        ...(typeof (card.linkval ?? card.level) === 'number' ? { level: (card.linkval ?? card.level)! } : {}),
        sets: card.card_sets!.map((set): [string, string, string] => [plainText(set.set_name), set.set_code.trim().toUpperCase(), plainText(set.set_rarity)]),
        images: (card.card_images ?? []).map((image) => image.id),
      })),
  };
}

/** "LOB-EN001" → lob, EN001. Null for a code that isn't set, hyphen, number. */
export function splitCode(code: string): { set: string; number: string } | null {
  const match = /^([A-Z0-9]+)-([A-Z0-9]+)$/.exec(code);
  return match ? { set: match[1]!.toLowerCase(), number: match[2]! } : null;
}

/** Rarities under a second spelling. */
const RARITY_SPELLINGS: Readonly<Record<string, string>> = { starfoil: 'starfoil-rare', 'extra-secret': 'extra-secret-rare' };
/** Notes from set lists that landed in the rarity field: they say nothing about the rarity. */
const NOT_A_RARITY = /^(\d*|new|reprint|new artwork|.* debut|force-smw|cr)$/i;

export function finishOf(rarity: string): string {
  if (NOT_A_RARITY.test(rarity)) return UNLISTED_RARITY;
  const code = rarityCode(rarity);
  return RARITY_SPELLINGS[code] ?? code;
}

/**
 * One printing per card, code and set: its rarities are its finishes. A set
 * printed again under its old codes (the 25th Anniversary boxes) gives a
 * second printing, numbered in release order.
 */
export function toPrintings(snapshot: YgoprodeckSnapshot, log: (message: string) => void = () => {}): Printing[] {
  const printings: Printing[] = [];
  const unknownRarities = new Map<string, number>();
  let badCodes = 0;
  for (const card of snapshot.cards) {
    const isMonster = card.attribute !== undefined && /monster|token/i.test(card.type);
    const attrs: NonNullable<Printing['attrs']> = {
      passcode: String(card.id).padStart(8, '0'),
      type: card.type,
      ...(card.race ? { race: card.race } : {}),
      ...(card.attribute ? { attribute: card.attribute } : {}),
      ...(card.level !== undefined ? { level: card.level } : {}),
      ...(isMonster && card.atk !== undefined ? { atk: card.atk < 0 ? '?' : card.atk } : {}),
      ...(isMonster && card.def !== undefined ? { def: card.def < 0 ? '?' : card.def } : {}),
    };
    const editions = new Map<string, { setName: string; code: string; rarities: Set<string> }>();
    for (const [setName, code, rarity] of card.sets) {
      // A promo listed both under its series and its own year ("… (series)") is one printing.
      if (setName.endsWith('(series)') && card.sets.some(([other, otherCode]) => otherCode === code && other !== setName)) continue;
      const key = `${code}\n${setName.toLowerCase()}`;
      const edition = editions.get(key) ?? { setName, code, rarities: new Set() };
      const finish = finishOf(rarity);
      if (!isKnownRarity(finish)) unknownRarities.set(rarity, (unknownRarities.get(rarity) ?? 0) + 1);
      edition.rarities.add(finish);
      editions.set(key, edition);
    }
    for (const { rarities } of editions.values()) if (rarities.size > 1) rarities.delete(UNLISTED_RARITY);
    const releasedOf = (edition: { setName: string }) => snapshot.released[edition.setName] ?? '';
    const uses = new Map<string, number>();
    // Without a date last: an old set's reprint is dated, a promo often isn't.
    const inOrder = [...editions.values()].sort(
      (a, b) => (releasedOf(a) || '9').localeCompare(releasedOf(b) || '9') || a.setName.localeCompare(b.setName),
    );
    for (const edition of inOrder) {
      const split = splitCode(edition.code);
      if (!split) {
        badCodes++;
        continue;
      }
      const use = (uses.get(edition.code) ?? 0) + 1;
      uses.set(edition.code, use);
      const released = releasedOf(edition);
      printings.push({
        id: `${card.id}-${edition.code}${use > 1 ? `-${use}` : ''}`,
        name: card.name,
        set: split.set,
        setName: edition.setName,
        number: split.number,
        code: edition.code,
        finishes: [...edition.rarities].sort(byRarity),
        // The only other language with sets of its own here: tournament packs printed in Portuguese.
        lang: split.number.startsWith('PT') ? 'pt' : 'en',
        ...(card.images[0] ? { image: pictureFile('yugioh', String(card.images[0])) } : {}),
        ...(released ? { released } : {}),
        attrs,
      });
    }
  }
  if (unknownRarities.size > 0) log(`Unknown rarities: ${[...unknownRarities].map(([rarity, count]) => `${rarity || '(none)'} (${count})`).join(', ')}`);
  if (badCodes > 0) log(`${badCodes} set codes aren't SET-NUMBER and were left out`);
  return printings;
}

/** Each card's artworks. YGOPRODeck doesn't say which printing has which, so they belong to the name. */
export function toArtworks(snapshot: YgoprodeckSnapshot): Artwork[] {
  return snapshot.cards.flatMap((card) =>
    card.images.map((id) => ({ id: String(id), name: card.name, image: `${IMAGES}/cards_small/${id}.jpg` })),
  );
}

async function fetchSnapshot(cacheDir: string, log: (message: string) => void): Promise<YgoprodeckSnapshot> {
  await mkdir(cacheDir, { recursive: true });
  const path = join(cacheDir, `ygoprodeck-${new Date().toISOString().slice(0, 10)}.json.gz`);
  if (existsSync(path)) return readSnapshot(path);
  // About 40 MB in one answer, made on request: give it time.
  const fetcher = new PoliteFetcher({ headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' }, minGapMs: 200, concurrency: 1, timeoutMs: 180_000 });
  const sets = await fetcher.json<YgoprodeckSet[]>(`${API}/cardsets.php`);
  const cards = await fetcher.json<{ data: YgoprodeckCard[] }>(`${API}/cardinfo.php`);
  if (!sets?.length || !cards?.data?.length) throw new Error('YGOPRODeck returned no cards');
  const snapshot = toSnapshot(cards.data, sets, new Date().toISOString());
  log(`YGOPRODeck: ${cards.data.length} cards, ${snapshot.cards.length} of them in a TCG set, ${sets.length} sets`);
  await writeFile(`${path}.partial`, gzipSync(JSON.stringify(snapshot)));
  await rename(`${path}.partial`, path);
  return snapshot;
}

export async function readSnapshot(path: string): Promise<YgoprodeckSnapshot> {
  const bytes = await readFile(path);
  return JSON.parse((path.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString('utf8')) as YgoprodeckSnapshot;
}

async function buildIndex(options: BuildOptions): Promise<BuiltGameData> {
  const log = options.log ?? console.log;
  const snapshot = options.sourceFile ? await readSnapshot(options.sourceFile) : await fetchSnapshot(options.cacheDir, log);
  const printings = toPrintings(snapshot, log);
  if (printings.length === 0) throw new Error('YGOPRODeck returned no printings');
  return {
    source: { name: 'YGOPRODeck', updatedAt: options.sourceFile ? 'local file' : snapshot.fetchedAt },
    printings,
    names: { names: [...new Set(printings.map((printing) => printing.name))].sort(), faces: {} },
    artworks: toArtworks(snapshot),
  };
}

/** The `cards_small` pictures (268×391): downloaded once each, at half the pace the API allows. They carry no version. */
export const ygoprodeckImages: IndexImageSource = {
  url: (image) => image,
  version: () => '1',
  fetcher: () => new PoliteFetcher({ headers: { 'User-Agent': USER_AGENT, Accept: 'image/jpeg,image/*;q=0.8' }, minGapMs: 100, concurrency: 4 }),
};

export const yugiohIndexBuilder: GameIndexBuilder = {
  id: 'yugioh',
  shardCount: 64,
  // Every card prints its set code, from the first set on.
  collectorsSince: '',
  images: ygoprodeckImages,
  hostsPictures: true,
  buildIndex,
};
