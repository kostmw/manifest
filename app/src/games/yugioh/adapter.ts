import { markdownFormat, plainListFormat } from '../../export/lists';
import type { ExtraColumn } from '../../export/types';
import type { CardRegions, GameAdapter } from '../adapter';
import type { Printing } from '../types';
import { matchYugiohSetCode, parseYugiohSetCode, yugiohPrintingPrior } from './collector';
import { formatYugiohExportLine, ydkDeck, ygoprodeckCsv } from './exports';
import { byRarity, isFoilRarity, RARITIES, rarityLabel } from './rarities';

const attr = (printing: Printing, key: string) => String(printing.attrs?.[key] ?? '');

const EXTRA_COLUMNS: readonly ExtraColumn[] = [
  { id: 'type', label: 'Type', value: (printing) => attr(printing, 'type') },
  { id: 'race', label: 'Monster type / Spell kind', value: (printing) => attr(printing, 'race') },
  { id: 'attribute', label: 'Attribute', value: (printing) => attr(printing, 'attribute') },
  { id: 'level', label: 'Level / Rank / Link', value: (printing) => attr(printing, 'level') },
  { id: 'atkDef', label: 'ATK / DEF', value: (printing) => (attr(printing, 'atk') ? [attr(printing, 'atk'), attr(printing, 'def')].filter(Boolean).join(' / ') : '') },
];

/** 59×86 mm, narrower and shorter than Magic's 63×88. */
export const YUGIOH_REGIONS: CardRegions = {
  size: { width: 488, height: 711 },
  // 13 px on every side, in the card's colour or nearly black: 1.6 mm of 59.
  border: 0.027,
  lightBorder: true,
  title: {
    search: { x: 30, y: 26, width: 385, height: 70 },
    wide: { x: 16, y: 26, width: 410, height: 70 },
    lineHeight: 34,
    expectedCenterY: 56,
  },
  collector: {
    // Under the picture, right-aligned, but farther left on Link Monsters, beside an arrow.
    search: { x: 286, y: 499, width: 172, height: 44 },
    lineHeight: 13,
    capitalHeight: 10,
    maxLines: 1,
    characters: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-',
    // Pendulum Monsters print the code at the bottom left of the text box.
    alternatives: [{ x: 14, y: 629, width: 180, height: 50 }],
  },
  art: { x: 58, y: 130, width: 372, height: 372 },
  outlines: [
    { id: 'frame-line', box: { x: 13, y: 13, width: 462, height: 685 } },
    { id: 'sleeve', box: { x: -13.5, y: -13.5, width: 515, height: 738 } },
  ],
  // What detection takes for a card when the card's own edge is lost: the picture with the
  // title above it, the picture alone (at an angle it looks card-shaped), the text box.
  // Measured on the eval sets.
  pieces: [
    { id: 'title-and-art', box: { x: 50, y: 27, width: 389, height: 497 } },
    { id: 'art', box: { x: 53, y: 125, width: 381, height: 381 } },
    { id: 'text-box', box: { x: 32, y: 448, width: 419, height: 223 } },
  ],
};

/**
 * A code printed in several rarities gives no way to tell which from its
 * art or text, so the batch says which to take: its lowest, or its highest.
 */
export function yugiohDefaultFinish(printing: Pick<Printing, 'finishes'>, highest: boolean): string {
  const finishes = [...printing.finishes].sort(byRarity);
  return (highest ? finishes.at(-1) : finishes[0]) ?? 'common';
}

export const yugioh: GameAdapter = {
  id: 'yugioh',
  displayName: 'Yu-Gi-Oh!',
  dataSource: { name: 'YGOPRODeck', url: 'https://ygoprodeck.com' },
  finishes: RARITIES,
  foilLabel: 'Foil',
  rarityFinishes: true,
  // The languages the TCG prints; the index has the English printings (and Portuguese tournament packs).
  languages: [
    { code: 'en', label: 'English' },
    { code: 'fr', label: 'French' },
    { code: 'de', label: 'German' },
    { code: 'it', label: 'Italian' },
    { code: 'pt', label: 'Portuguese' },
    { code: 'es', label: 'Spanish' },
  ],
  conditions: [
    { code: 'M', label: 'Mint' },
    { code: 'NM', label: 'Near Mint' },
    { code: 'LP', label: 'Lightly Played' },
    { code: 'MP', label: 'Moderately Played' },
    { code: 'HP', label: 'Heavily Played' },
    { code: 'D', label: 'Damaged' },
  ],
  defaultLang: 'en',
  defaultCondition: 'NM',
  extraColumns: EXTRA_COLUMNS,
  formatExportLine: formatYugiohExportLine,
  regions: YUGIOH_REGIONS,
  parseCollectorLine: parseYugiohSetCode,
  matchCollector: matchYugiohSetCode,
  printingPrior: yugiohPrintingPrior,
  defaultFinish: yugiohDefaultFinish,
  isFoil: isFoilRarity,
  exportFormats: [
    plainListFormat(formatYugiohExportLine, 'Works almost everywhere, including AI chats. Each card appears once, under its name.'),
    ydkDeck,
    markdownFormat({
      formatLine: formatYugiohExportLine,
      note: 'A table plus a list ready to paste. Add type, attribute and level for an AI to sort the cards by.',
      finishLabel: rarityLabel,
      extraColumns: EXTRA_COLUMNS,
    }),
    ygoprodeckCsv(rarityLabel),
  ],
};
