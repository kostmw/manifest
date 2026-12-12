import { describe, expect, it } from 'vitest';
import { allGames, getGame, isGameId, thumbnailUrl } from './registry';

describe('registry', () => {
  it('lists every game once, each under its own id', () => {
    const games = allGames();
    expect(games.length).toBeGreaterThan(0);
    expect(new Set(games.map((game) => game.id)).size).toBe(games.length);
    for (const game of games) expect(getGame(game.id)).toBe(game);
  });

  it('gives every game a data source to credit and a foil word', () => {
    for (const game of allGames()) {
      expect(game.dataSource.name).not.toBe('');
      expect(game.dataSource.url).toMatch(/^https:\/\//);
      expect(game.foilLabel).not.toBe('');
      // The batch's "everything is foil" setting needs a plain finish to fall back to.
      expect(game.finishes.some((finish) => !game.isFoil(finish.code))).toBe(true);
      expect(game.finishes.some((finish) => game.isFoil(finish.code))).toBe(true);
    }
  });

  it('knows only its own game ids', () => {
    expect(isGameId('mtg')).toBe(true);
    expect(isGameId('toString')).toBe(false);
    expect(isGameId('chess')).toBe(false);
    expect(isGameId(undefined)).toBe(false);
  });
});

describe('thumbnailUrl', () => {
  it("points a Magic card at Scryfall's small image", () => {
    expect(thumbnailUrl('mtg', 'https://cards.scryfall.io/normal/front/a/b/ab.jpg?1')).toBe('https://cards.scryfall.io/small/front/a/b/ab.jpg?1');
  });
});
