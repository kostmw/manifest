/**
 * Card images for building the fingerprint index. Each game says where its
 * pictures come from (`IndexImageSource`): Magic's from Scryfall's image CDN
 * in the `small` size (146×204, about 12 KB), plenty for 32×32 perceptual
 * hashes. Fingerprints average boxes of the picture exactly, so a larger
 * picture of the same card gives the same hash. A local directory can keep
 * the images between builds; CI keeps only the hashes. Images never go into
 * git.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PoliteFetcher } from './politeFetch';

export const IMAGE_HEADERS = {
  'User-Agent': 'ManifestIndexBuilder/0.1 (+https://github.com/kostmw/manifest)',
  Accept: 'image/jpeg,image/*;q=0.8',
};

/** Where a game's index pictures come from. Pictures must be JPEG. */
export interface IndexImageSource {
  /** The picture to fingerprint, from the index's `Printing.image`. */
  url(image: string): string;
  /** Changes whenever the picture does, so that its cached fingerprint is made again. */
  version(url: string): string;
  /** Paces the downloads as the image host asks. */
  fetcher(): PoliteFetcher;
}

/** The index stores `normal` URLs; Scryfall's sizes differ only in this path part. */
export function smallImageUrl(normalUrl: string): string {
  return normalUrl.replace('/normal/', '/small/');
}

/** Scryfall appends a timestamp that changes whenever the scan does. */
export function imageVersion(url: string): string {
  return /\?(\d+)/.exec(url)?.[1] ?? '';
}

export function scryfallImageFetcher(): PoliteFetcher {
  // *.scryfall.io has no published rate limit; this stays at the API's polite 50 ms anyway.
  return new PoliteFetcher({ headers: IMAGE_HEADERS, minGapMs: 50, concurrency: 6 });
}

export const scryfallImages: IndexImageSource = { url: smallImageUrl, version: imageVersion, fetcher: scryfallImageFetcher };

export class CardImageStore {
  constructor(
    private readonly fetcher: PoliteFetcher,
    /** Keep downloaded images here, or null to keep nothing. */
    private readonly dir: string | null,
    private readonly source: IndexImageSource = scryfallImages,
  ) {}

  private path(id: string, version: string): string {
    return join(this.dir!, id.slice(0, 2), `${id}.${version || '0'}.jpg`);
  }

  has(id: string, image: string): boolean {
    return this.dir !== null && existsSync(this.path(id, this.source.version(this.source.url(image))));
  }

  /** JPEG bytes, or null when the host has no image. */
  async get(id: string, image: string): Promise<Uint8Array | null> {
    const url = this.source.url(image);
    const version = this.source.version(url);
    if (this.dir) {
      const path = this.path(id, version);
      if (existsSync(path)) return new Uint8Array(await readFile(path));
    }
    const bytes = await this.fetcher.bytes(url);
    if (bytes && this.dir) {
      const path = this.path(id, version);
      await mkdir(join(this.dir, id.slice(0, 2)), { recursive: true });
      await writeFile(`${path}.partial`, bytes);
      await rename(`${path}.partial`, path);
    }
    return bytes;
  }
}
