import type { GameId, NameDictionary, Printing } from '../../app/src/games/types';
import type { IndexImageSource } from '../cardImages';

export interface BuiltGameData {
  source: { name: string; updatedAt: string };
  printings: Printing[];
  names: NameDictionary;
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
  buildIndex(options: BuildOptions): Promise<BuiltGameData>;
}
