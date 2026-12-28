import type { GameId, NameDictionary, Printing } from '../../app/src/games/types';
import type { IndexImageSource } from '../cardImages';

/** One of a card's artworks, for a game whose data doesn't say which printing has which (GameIndex.artworksByName). */
export interface Artwork {
  id: string;
  /** The card's name, as its printings have it. */
  name: string;
  /** Its picture at the data source, as `IndexImageSource.url` takes it. */
  image: string;
}

export interface BuiltGameData {
  source: { name: string; updatedAt: string };
  printings: Printing[];
  names: NameDictionary;
  /** Fingerprinted instead of the printings' own pictures, a name's best-known artwork first. */
  artworks?: Artwork[];
}

export interface BuildOptions {
  /** Read this local file instead of downloading the source data. */
  sourceFile?: string;
  cacheDir: string;
  log?: (message: string) => void;
}

/**
 * The offline half of a game adapter. It is separate from the client adapter
 * in app/src/games because it needs Node APIs and must never reach the bundle.
 */
export interface GameIndexBuilder {
  id: GameId;
  shardCount: number;
  /**
   * Only printings released from this ISO date on go into the collector-line
   * index: older cards print no set code, so a collector line can't name them.
   */
  collectorsSince: string;
  /** Where the pictures for visual fingerprints come from. */
  images: IndexImageSource;
  /**
   * The data source wants its pictures served from this site rather than
   * linked to: the printings' `image` is a path under data/ (pictureFile in
   * scripts/pictures.ts), and the build puts a small copy there.
   */
  hostsPictures?: boolean;
  buildIndex(options: BuildOptions): Promise<BuiltGameData>;
}
