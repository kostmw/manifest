import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import jpeg from 'jpeg-js';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { POKEMON_REGIONS } from '../app/src/games/pokemon/adapter';
import { buildFingerprints } from './fingerprints';
import { pictureFile, pictureId, PictureStore } from './pictures';
import { PoliteFetcher } from './politeFetch';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'pictures-'));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

/** A made-up card picture at YGOPRODeck's small size. */
const card = () => {
  const data = new Uint8Array(268 * 391 * 4);
  for (let i = 0; i < data.length; i += 4) data.set([(i / 97) % 256, (i / 1013) % 256, 120, 255], i);
  return new Uint8Array(jpeg.encode({ width: 268, height: 391, data }, 90).data);
};

describe('PictureStore', () => {
  it('names a picture by its path under data/', () => {
    expect(pictureFile('yugioh', '89631139')).toBe('pictures/yugioh/89631139.webp');
    expect(pictureId('pictures/yugioh/89631139.webp')).toBe('89631139');
  });

  it('keeps small WebP copies and publishes only the ones asked for', async () => {
    const store = new PictureStore('yugioh', join(dir, 'cache'));
    await store.save('1', card());
    await store.save('2', card());
    expect(new PictureStore('yugioh', join(dir, 'cache')).has('2')).toBe(true);

    const out = join(dir, 'out');
    expect(store.publish(new Set(['1', '2']), out)).toBe(2);
    // The next build drops a picture no printing uses, and one it doesn't have is no file.
    expect(store.publish(new Set(['1', '3']), out)).toBe(1);
    expect(await readdir(join(out, 'pictures/yugioh'))).toEqual(['1.webp']);
    const { format, width, height } = await sharp(await readFile(join(out, 'pictures/yugioh/1.webp'))).metadata();
    expect({ format, width, height }).toEqual({ format: 'webp', width: 240, height: 350 });
  });
});

describe('buildFingerprints with pictures', () => {
  it('downloads a picture once for both, and again only when the copy got lost', async () => {
    let requests = 0;
    class Fake extends PoliteFetcher {
      override async bytes() {
        requests++;
        return card();
      }
    }
    const build = () =>
      buildFingerprints([{ id: '7', image: 'https://example.com/7.jpg' }], {
        mode: 'fetch',
        regions: POKEMON_REGIONS,
        images: { url: (image) => image, version: () => '1', fetcher: () => new Fake({ headers: {} }) },
        cacheFile: join(dir, 'fingerprints.json'),
        imageDir: null,
        pictures: new PictureStore('yugioh', join(dir, 'cache')),
      });
    expect((await build()).fingerprints.has('7')).toBe(true);
    await build();
    expect(requests).toBe(1);
    await rm(join(dir, 'cache'), { recursive: true });
    expect((await build()).fingerprints.has('7')).toBe(true);
    expect(requests).toBe(2);
  });
});
