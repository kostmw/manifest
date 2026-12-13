import { markdownFormat, plainListFormat } from '../../export/lists';
import type { ExtraColumn } from '../../export/types';
import type { CardRegions, GameAdapter } from '../adapter';
import type { Printing } from '../types';
import { matchPokemonCollector, parsePokemonCollectorLine, pokemonPrintingPrior } from './collector';
import { formatPokemonExportLine, pokemonCsv, tcgLiveDeckList } from './exports';

/**
 * A plain card, a card whose picture is holo, and reverse holo (everything
 * but the picture shines). Printings list the ones TCGdex knows they come in.
 */
const FINISHES = [
  { code: 'normal', label: 'Normal' },
  { code: 'holo', label: 'Holo' },
  { code: 'reverse', label: 'Reverse holo' },
];

const finishLabel = (finish: string) => FINISHES.find((choice) => choice.code === finish)?.label ?? finish;

const EXTRA_COLUMNS: readonly ExtraColumn[] = [
  { id: 'category', label: 'Type', value: (printing) => String(printing.attrs?.category ?? '') },
  { id: 'rarity', label: 'Rarity', value: (printing) => String(printing.attrs?.rarity ?? '') },
];

/**
 * First estimates for Scarlet & Violet and Sword & Shield cards (63×88 mm,
 * the same shape as Magic's), to be measured on TCGdex's pictures once the
 * Pokémon eval set exists. The name sits at the top left beside the stage,
 * lower on Trainer cards, so the title band is tall and stops short of the HP.
 */
export const POKEMON_REGIONS: CardRegions = {
  size: { width: 488, height: 680 },
  // 19 px of 488 on every side, measured on TCGdex's pictures of every era.
  border: 0.039,
  lightBorder: true,
  title: {
    search: { x: 22, y: 14, width: 340, height: 96 },
    wide: { x: 12, y: 14, width: 360, height: 96 },
    lineHeight: 28,
    expectedCenterY: 46,
  },
  // Regulation mark, set code (white on a dark box from Scarlet & Violet on), language and number/size at
  // the bottom left from Sword & Shield on, between the illustrator's line and the copyright line.
  // Measured on TCGdex's pictures: the number line lies at y 640–660. Older cards print the number at
  // the bottom right, outside this band, and are found by their name and artwork.
  collector: { search: { x: 16, y: 626, width: 244, height: 50 }, lineHeight: 13, maxLines: 2, reversedBoxes: true },
  art: { x: 38, y: 64, width: 412, height: 276 },
  outlines: [
    { id: 'frame-line', box: { x: 22, y: 22, width: 444, height: 636 } },
    { id: 'sleeve', box: { x: -13.5, y: -13.5, width: 515, height: 707 } },
  ],
  // Pieces of a card that detection can take for a whole one, turned sideways: the art box
  // (412×276, close to a card's shape on its side) and everything below it.
  pieces: [
    { id: 'art', box: { x: 38, y: 64, width: 412, height: 276 } },
    { id: 'below-art', box: { x: 0, y: 344, width: 488, height: 336 } },
  ],
};

/** Plain when the card comes plain; holo cards are holo. Reverse holo when the batch asks for it and the card comes that way. */
export function pokemonDefaultFinish(printing: Pick<Printing, 'finishes'>, reverse: boolean): string {
  const { finishes } = printing;
  if (reverse && finishes.includes('reverse')) return 'reverse';
  return finishes.find((finish) => finish === 'normal') ?? finishes.find((finish) => finish === 'holo') ?? finishes[0] ?? 'normal';
}

export const pokemon: GameAdapter = {
  id: 'pokemon',
  displayName: 'Pokémon',
  dataSource: { name: 'TCGdex', url: 'https://tcgdex.dev' },
  finishes: FINISHES,
  // A holo card is holo by nature; what a batch sorts out is the reverse holos.
  foilLabel: 'Reverse holo',
  logoNames: true,
  languagePrintings: true,
  languages: [
    { code: 'en', label: 'English' },
    { code: 'ja', label: 'Japanese' },
    { code: 'ko', label: 'Korean' },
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
  formatExportLine: formatPokemonExportLine,
  regions: POKEMON_REGIONS,
  parseCollectorLine: parsePokemonCollectorLine,
  matchCollector: matchPokemonCollector,
  printingPrior: pokemonPrintingPrior,
  defaultFinish: pokemonDefaultFinish,
  isFoil: (finish) => finish === 'reverse',
  // The index stores TCGdex's `high` pictures (600×825); `low` is 245×337.
  thumbnailUrl: (imageUrl) => imageUrl.replace(/\/high\.webp$/, '/low.webp'),
  exportFormats: [
    plainListFormat(formatPokemonExportLine, 'Works almost everywhere, including AI chats. Each card appears once, under its name.'),
    tcgLiveDeckList,
    markdownFormat({
      formatLine: formatPokemonExportLine,
      note: 'A table plus a list ready to paste. Add type and rarity for an AI to sort the cards by.',
      finishLabel,
      extraColumns: EXTRA_COLUMNS,
    }),
    pokemonCsv(finishLabel),
  ],
};
