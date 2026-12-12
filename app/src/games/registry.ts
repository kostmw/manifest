import type { GameAdapter } from './adapter';
import { mtg } from './mtg/adapter';
import { pokemon } from './pokemon/adapter';
import type { GameId } from './types';

const GAMES: Record<GameId, GameAdapter> = { mtg, pokemon };

/** The game of the first batch, and of anything that has no batch to go by. */
export const DEFAULT_GAME: GameId = 'mtg';

export function getGame(id: GameId): GameAdapter {
  return GAMES[id];
}

/** Every game this version of the app can scan, in the order offered. */
export function allGames(): GameAdapter[] {
  return Object.values(GAMES);
}

/** Whether a stored value (a backup, an old batch) names a game this version knows. */
export function isGameId(value: unknown): value is GameId {
  return typeof value === 'string' && Object.hasOwn(GAMES, value);
}

/** A lighter picture for lists, where the game has one. */
export function thumbnailUrl(game: GameId, imageUrl: string): string {
  return getGame(game).thumbnailUrl?.(imageUrl) ?? imageUrl;
}
