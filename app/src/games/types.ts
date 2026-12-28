/** Shared by the app and the offline index builders, so it must stay free of browser and Node APIs. */

export type GameId = 'mtg' | 'pokemon' | 'yugioh';

/** One printing as stored in the index. Game-specific fields live in `attrs`, read only by that game's adapter. */
export interface Printing {
  id: string;
  /** Full name as the data source spells it, e.g. "Delver of Secrets // Insectile Aberration". */
  name: string;
  /** Shorter name for plain lists, when it differs from `name`. */
  exportName?: string;
  /**
   * The name printed on the card, when it isn't its own (Universes Beyond and
   * renamed Secret Lair cards, a printing in another language): shown beside
   * `name` so the user recognises the card, never exported. Absent from
   * indexes built before it existed.
   */
  printedName?: string;
  set: string;
  setName: string;
  number: string;
  /** Set and number as the card prints them, when that isn't "SET NUMBER" (Yu-Gi-Oh!'s "LOB-EN001"). */
  code?: string;
  finishes: string[];
  lang: string;
  /** The picture's address, or its path under the site's data/ where the game's pictures are re-hosted. */
  image?: string;
  /** ISO date. */
  released?: string;
  attrs?: Record<string, string | number | string[]>;
}

export interface NameDictionary {
  /** Unique full names, sorted. */
  names: string[];
  /** Each face of a multi-face card, mapped to the full names it belongs to. */
  faces: Record<string, string[]>;
  /**
   * Names printed on a card in place of its own (Universes Beyond and Godzilla
   * series cards, some Secret Lairs), mapped to the full names. Optional, so an
   * index built before they existed still loads.
   */
  aliases?: Record<string, string[]>;
}

export interface IndexFile {
  file: string;
  bytes: number;
  sha256: string;
}

export interface GameIndex {
  source: { name: string; updatedAt: string };
  counts: { names: number; printings: number };
  names: IndexFile;
  shards: IndexFile[];
  /**
   * Visual fingerprints, one file per printings shard and in the same order
   * (see hashShard.ts). Missing from indexes built without images; the app
   * then recognizes by text alone.
   */
  hashes?: IndexFile[];
  /**
   * Set when the game's data doesn't say which artwork a printing has
   * (Yu-Gi-Oh!): the fingerprints in the rows of a name's printings are then
   * the name's different artworks, in no relation to the printing of the same
   * row, and every printing of the name is compared with all of them.
   */
  artworksByName?: true;
  /** Which fingerprint algorithm built `hashes`; see recognize/fingerprint.ts. */
  fingerprint?: { version: number; rowBytes: number; imageSize: string };
  /** Set code → collector number → name, for reading a card by its collector line alone (collectorIndex.ts). */
  collectors?: IndexFile;
  /** Every set's code, name and release date, for locking a batch to sets (sets.ts). Missing from indexes built before M4. */
  sets?: IndexFile;
}

export interface IndexManifest {
  schema: 1;
  buildDate: string;
  games: Partial<Record<GameId, GameIndex>>;
}

/** Hosting limit for one static file. Index builds fail rather than exceed it. */
export const MAX_ASSET_BYTES = 20 * 1024 * 1024;
