/**
 * Yu-Gi-Oh! rarities, which this app keeps as a printing's finishes: one set
 * code ("RA01-EN001") can come in several, with the same art, name and code,
 * told apart only by where the card is foil. Commonest first, which is also
 * the order a printing's finishes are listed in.
 *
 * Shared by the index builder and the app, so it must stay free of browser and Node APIs.
 */
import type { Choice } from '../adapter';

/** Shown for a printing whose rarity the data doesn't have. */
const UNLISTED = 'Rarity not listed';

const LABELS = [
  'Common',
  'Short Print',
  'Super Short Print',
  'Normal Parallel Rare',
  'Duel Terminal Normal Parallel Rare',
  'Duel Terminal Normal Rare Parallel Rare',
  UNLISTED,
  'Rare',
  'Duel Terminal Rare Parallel Rare',
  'Starfoil Rare',
  'Shatterfoil Rare',
  'Mosaic Rare',
  'Super Rare',
  'Super Parallel Rare',
  'Duel Terminal Super Parallel Rare',
  'Ultra Rare',
  'Ultra Parallel Rare',
  'Duel Terminal Ultra Parallel Rare',
  "Ultra Rare (Pharaoh's Rare)",
  'Gold Rare',
  'Premium Gold Rare',
  'Secret Rare',
  'Extra Secret Rare',
  'Ultra Secret Rare',
  'Gold Secret Rare',
  'Prismatic Secret Rare',
  'Platinum Rare',
  'Platinum Secret Rare',
  '10000 Secret Rare',
  'Ultimate Rare',
  'Grand Master Rare',
  "Collector's Rare",
  'Quarter Century Secret Rare',
  'Ghost/Gold Rare',
  'Ghost Rare',
  'Starlight Rare',
] as const;

/** "Collector's Rare" → "collectors-rare". */
export function rarityCode(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export const RARITIES: readonly Choice[] = LABELS.map((label) => ({ code: rarityCode(label), label }));

const RANK = new Map(RARITIES.map(({ code }, rank) => [code, rank]));

/** Whether the app knows this rarity's name and place in the order. */
export const isKnownRarity = (code: string) => RANK.has(code);

export const UNLISTED_RARITY = rarityCode(UNLISTED);

/** Commonest first; rarities this version doesn't know go last, by code. */
export function byRarity(a: string, b: string): number {
  return (RANK.get(a) ?? RANK.size) - (RANK.get(b) ?? RANK.size) || (a < b ? -1 : a > b ? 1 : 0);
}

/** The rarity's name; for one this version doesn't know, its code in words. */
export function rarityLabel(code: string): string {
  return RARITIES.find((choice) => choice.code === code)?.label ?? code.replace(/-/g, ' ').replace(/(^| )[a-z]/g, (letter) => letter.toUpperCase());
}

/** Rarities without any foil; a Rare's silver name alone doesn't count as one. */
const PLAIN = new Set(['common', 'short-print', 'super-short-print', 'rarity-not-listed', 'rare']);

/** Whether the picture (or the whole card) is foil. */
export const isFoilRarity = (code: string) => !PLAIN.has(code);
