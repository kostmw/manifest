/**
 * The site's own copies of card pictures, for a data source that asks for
 * them not to be linked to (YGOPRODeck). Each is made once, from the same
 * download as its fingerprint, as a small WebP kept in a cache directory
 * between builds (CI keeps it in the Actions cache), and copied into the
 * index as `pictures/<game>/<id>.webp`. They never go into git.
 *
 * One file a picture rather than sheets of many: a page shows a handful of
 * pictures from all over the index, and would load a whole sheet for each.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { GameId } from '../app/src/games/types';

/** Wide enough for the review's side-by-side view on a phone (about 180 CSS pixels), at about 12 KB. */
const WIDTH = 240;
const QUALITY = 50;

/** A picture's path under the site's data/, as `Printing.image` has it. */
export const pictureFile = (game: GameId, id: string) => `pictures/${game}/${id}.webp`;
export const pictureId = (file: string) => /([^/]+)\.webp$/.exec(file)?.[1] ?? null;

export class PictureStore {
  private readonly dir: string;
  private readonly known: Set<string>;

  constructor(
    private readonly game: GameId,
    cacheDir: string,
  ) {
    this.dir = join(cacheDir, game);
    this.known = new Set(existsSync(this.dir) ? readdirSync(this.dir).filter((file) => file.endsWith('.webp')).map((file) => file.slice(0, -5)) : []);
  }

  has(id: string): boolean {
    return this.known.has(id);
  }

  async save(id: string, jpeg: Uint8Array): Promise<void> {
    const webp = await sharp(jpeg).resize({ width: WIDTH, withoutEnlargement: true }).webp({ quality: QUALITY, effort: 6 }).toBuffer();
    await mkdir(this.dir, { recursive: true });
    const path = join(this.dir, `${id}.webp`);
    await writeFile(`${path}.partial`, webp);
    await rename(`${path}.partial`, path);
    this.known.add(id);
  }

  /** Copies these pictures into the index, and removes any left there by an earlier build. Returns how many there are. */
  publish(ids: ReadonlySet<string>, outDir: string): number {
    const target = join(outDir, 'pictures', this.game);
    rmSync(target, { recursive: true, force: true });
    mkdirSync(target, { recursive: true });
    let count = 0;
    for (const id of ids) {
      if (!this.has(id)) continue;
      copyFileSync(join(this.dir, `${id}.webp`), join(target, `${id}.webp`));
      count++;
    }
    return count;
  }
}
