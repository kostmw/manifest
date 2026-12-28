/**
 * The Yu-Gi-Oh! eval cards: 200 scans of real cards from Yugipedia, a fixed
 * list (yugioh-scans.json: the scan's address and which printing it is).
 * YGOPRODeck's pictures, which the index is made of, are drawn mock-ups
 * without the set code, so photos rendered from them would test nothing; the
 * scans are other pictures of the same cards, set code, foil and all. They
 * are downloaded to .cache/eval once, never into git.
 */
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { isFoilRarity, rarityCode } from '../../app/src/games/yugioh/rarities';
import type { RgbaImage } from '../../app/src/vision/image';
import type { PhoneCard } from './selectCards';

interface YugiohScan {
  /** The scan on img.yugipedia.com. */
  scan: string;
  /** The printing's id in the index. */
  id: string;
  name: string;
  /** As printed: "LOB-EN001". */
  code: string;
  rarity: string;
  /** The card's kind: effect, normal, spell, trap, fusion, ritual, synchro, xyz, link, pendulum. */
  kind: string;
  released?: string;
}

/** From here on, cards look and are numbered as today's are. */
const MODERN_SINCE = '2010-01-01';

export async function selectYugiohCards(): Promise<PhoneCard[]> {
  const scans = JSON.parse(await readFile('tests/eval/yugioh-scans.json', 'utf8')) as YugiohScan[];
  return scans.map((scan): PhoneCard => {
    const [set, number] = scan.code.split('-') as [string, string];
    const foil = isFoilRarity(rarityCode(scan.rarity));
    const old = (scan.released ?? '9999') < MODERN_SINCE;
    return {
      id: scan.id,
      name: scan.name,
      set: set.toLowerCase(),
      number,
      lang: 'en',
      layout: 'normal',
      frame: scan.kind,
      image: scan.scan,
      stratum: scan.kind,
      tags: [scan.kind, old ? 'old-frame' : 'modern', foil ? 'foil' : 'plain'],
      foil,
    };
  });
}

/** The `phone` set's cards: every other one of each kind. */
export async function selectYugiohPhoneCards(): Promise<PhoneCard[]> {
  const seen = new Map<string, number>();
  return (await selectYugiohCards()).filter(({ stratum }) => {
    const nth = seen.get(stratum) ?? 0;
    seen.set(stratum, nth + 1);
    return nth % 2 === 0;
  });
}

/** A scan at the card's shape and twice the canonical size at most, so that a photo rendered from it isn't aliased. */
export async function readYugiohScan(path: string): Promise<RgbaImage> {
  const { data, info } = await sharp(path)
    .flatten({ background: '#808080' })
    .resize(690, 1005, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
}
