/**
 * Builds the index artifacts that the app downloads, for every game.
 *
 *   npm run index:build                    # Scryfall's bulk data, TCGdex and YGOPRODeck, into data/
 *   npm run index:build -- --games mtg     # one game; the manifest keeps the others already in --out
 *   npm run index:build -- --source f.jsonl --out dir                        # Magic from a local file, for tests
 *   npm run index:build -- --source pokemon=tcgdex.json --source mtg=f.jsonl # each game from a local file
 *
 * With --source and no --games, only the games given a source are built.
 *
 * Fingerprints (visual hashes) need every card's image. They are cached in
 * --fingerprint-cache (one file per game) with the image version they came
 * from, so only new or changed cards are downloaded. --fingerprints
 * cache-only builds from the cache without downloading; --fingerprints none
 * leaves them out (tests). --images dir keeps the downloaded images too.
 *
 * A game whose pictures the site must serve itself (Yu-Gi-Oh!) gets them from
 * the same downloads, kept in --pictures and copied to <out>/pictures. A
 * printing whose picture isn't there has no `image`.
 */
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { getGame, isGameId } from '../app/src/games/registry';
import type { GameId, GameIndex } from '../app/src/games/types';
import { FINGERPRINT_BYTES, FINGERPRINT_VERSION } from '../app/src/recognize/fingerprint';
import { buildFingerprints, type FingerprintMode } from './fingerprints';
import { mtgIndexBuilder } from './games/mtg';
import { pokemonIndexBuilder } from './games/pokemon';
import { yugiohIndexBuilder } from './games/yugioh';
import type { GameIndexBuilder } from './games/types';
import { pictureId, PictureStore } from './pictures';
import { writeGameIndex, writeManifest, type FingerprintData } from './writeIndex';

const BUILDERS: Record<GameId, GameIndexBuilder> = { mtg: mtgIndexBuilder, pokemon: pokemonIndexBuilder, yugioh: yugiohIndexBuilder };

const { values } = parseArgs({
  options: {
    games: { type: 'string' },
    source: { type: 'string', multiple: true },
    out: { type: 'string', default: 'data' },
    cache: { type: 'string', default: '.cache/bulk' },
    fingerprints: { type: 'string', default: 'fetch' },
    'fingerprint-cache': { type: 'string', default: '.cache/fingerprints' },
    pictures: { type: 'string', default: '.cache/pictures' },
    images: { type: 'string' },
  },
});

const mode = values.fingerprints as FingerprintMode;
if (!['fetch', 'cache-only', 'none'].includes(mode)) throw new Error(`--fingerprints must be fetch, cache-only or none`);

/** `game=path`, or a bare path for Magic (as before there was another game). */
const sources = new Map<GameId, string>();
for (const source of values.source ?? []) {
  const [, game, path] = /^([a-z]+)=(.+)$/.exec(source) ?? [null, 'mtg', source];
  if (!isGameId(game)) throw new Error(`--source names an unknown game: ${game}`);
  sources.set(game, path!);
}

const games: GameId[] = values.games
  ? values.games.split(',').map((game) => {
      if (!isGameId(game)) throw new Error(`--games names an unknown game: ${game}`);
      return game;
    })
  : sources.size > 0
    ? [...sources.keys()]
    : (Object.keys(BUILDERS) as GameId[]);

const started = Date.now();
const total = (files: { bytes: number }[] = []) => files.reduce((sum, file) => sum + file.bytes, 0);
const built: Partial<Record<GameId, GameIndex>> = {};

// One game failing fails the build, so the deploy keeps the last full index rather than lose a game.
for (const game of games) {
  const builder = BUILDERS[game];
  const data = await builder.buildIndex({ sourceFile: sources.get(game), cacheDir: values.cache!, log: console.log });

  let fingerprints: FingerprintData | undefined;
  const pictures = builder.hostsPictures && mode !== 'none' ? new PictureStore(game, values.pictures!) : undefined;
  if (mode !== 'none') {
    const result = await buildFingerprints(data.artworks ?? data.printings, {
      mode,
      regions: getGame(game).regions,
      images: builder.images,
      cacheFile: join(values['fingerprint-cache']!, `${game}.json`),
      imageDir: values.images ?? null,
      pictures,
      log: console.log,
    });
    fingerprints = { version: FINGERPRINT_VERSION, rowBytes: FINGERPRINT_BYTES, imageSize: 'small', byId: result.fingerprints };
  }

  if (builder.hostsPictures) {
    const shown = new Set<string>();
    for (const printing of data.printings) {
      const id = printing.image && pictureId(printing.image);
      if (id && pictures?.has(id)) shown.add(id);
      else delete printing.image;
    }
    if (pictures) console.log(`pictures: ${pictures.publish(shown, values.out!)} for the site to serve`);
  }

  const index = await writeGameIndex(game, data, builder, values.out!, fingerprints);
  built[game] = index;

  const shardBytes = index.shards.map((shard) => shard.bytes);
  console.log(`${game}: ${index.counts.printings} printings, ${index.counts.names} names (${index.source.updatedAt})`);
  console.log(`names: ${(index.names.bytes / 1e6).toFixed(2)} MB, collectors: ${(total(index.collectors ? [index.collectors] : []) / 1e6).toFixed(2)} MB`);
  console.log(
    `shards: ${shardBytes.length}, largest ${(Math.max(...shardBytes) / 1e6).toFixed(2)} MB, ` +
      `total ${(total(index.shards) / 1e6).toFixed(1)} MB`,
  );
  console.log(
    index.hashes
      ? `fingerprints: ${fingerprints!.byId.size} of ${(data.artworks ?? data.printings).length} ${data.artworks ? 'artworks' : 'printings'}, ${(total(index.hashes) / 1e6).toFixed(2)} MB`
      : 'fingerprints: none',
  );
}

await writeManifest(values.out!, built, new Date().toISOString());
console.log(`done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
