import type { ExportFormat, ExportRow, ExtraColumn, LineStyle } from '../export/types';
import type { CollectorRegion } from '../recognize/collectorCrop';
import type { TitleRegion } from '../recognize/titleCrop';
import type { Box } from '../vision/image';
import type { GameId, Printing } from './types';

export interface Choice {
  code: string;
  label: string;
}

/**
 * Where things are on an upright, rectified card. Every box is in pixels of
 * `size`, the canonical size cards are warped to, which also fixes the card's
 * aspect ratio for detection.
 */
export interface CardRegions {
  size: { width: number; height: number };
  /** Printed border width at the top and sides, as a share of the card's width. Helps detection on dark mats. */
  border: number;
  /**
   * The border is light or coloured and as wide on every side (Pokémon's
   * yellow and silver). On a busy background the card's own edge merges with
   * the background while the border's inner edge stays a clean outline, so
   * detection looks for the card's edge just outside it (vision/detect.ts).
   */
  lightBorder?: boolean;
  /** The band searched for the title line; see recognize/titleCrop. */
  title: TitleRegion;
  /** The band searched for the collector line (MTG: bottom left); see recognize/collectorCrop. */
  collector: CollectorRegion;
  /** Artwork, for visual fingerprints. */
  art: Box;
  /**
   * Where else a detected outline can lie on the card, in card pixels, besides
   * the card's own edge: the frame line inside a dark border on a dark mat, a
   * sleeve's edge. The art hash tries each and keeps the best fit.
   */
  outlines: readonly { id: string; box: Box }[];
  /**
   * Parts of the card that detection can take for the whole card when the
   * card's own edge is faint (art running to the edge, a dark border in a
   * dark box), in card pixels: an outline whose read names nothing may be one
   * of these, and the card around it is tried (see recognize/pipeline.ts).
   */
  pieces?: readonly { id: string; box: Box }[];
}

/** What a collector line says, as far as OCR could read it. */
export interface CollectorReading {
  /** Collector numbers, without leading zeros, most likely first. */
  numbers: string[];
  /** Set codes the text could spell, upper case, most likely first. */
  sets: string[];
  /**
   * Set codes found only by reading past a separator that came out as a
   * letter or digit: used when matching a printing, but they don't make one
   * reading look fuller than another.
   */
  looseSets?: string[];
  /**
   * True when the numbers are guesses from loose digits (a lost slash or
   * rarity), not a recognizable collector-number shape: weaker evidence.
   */
  looseNumbers?: boolean;
  /** The printed set size ("261" in "083/261"), when there is one. */
  total?: string;
  rarity?: string;
  /** The data source's language code, when printed. */
  lang?: string;
  /**
   * The line is one code that matchCollector compares whole with a printing's,
   * misread characters and all (Yu-Gi-Oh!'s "LOB-EN001"): `text` holds every
   * reading of it, and a number misread is not looked for again.
   */
  wholeCode?: true;
  /** The OCR text it came from. */
  text: string;
}

/** How a collector reading fits one printing. */
export interface CollectorMatch {
  /** `close`: a likely misreading of the number (see digitMisreads.ts), told only among one name's printings. */
  number: 'exact' | 'close' | 'conflict' | 'unread';
  set: 'exact' | 'close' | 'conflict' | 'unread';
  /**
   * Evidence for this printing: about 1.6 when set and number both match,
   * 1 for the number alone (less when the number was a loose guess),
   * negative when what was read contradicts it, 0 when nothing was read.
   */
  score: number;
}

/**
 * Everything the shared app needs to know about one game. Index building lives
 * in scripts/games because it needs Node.
 */
export interface GameAdapter {
  id: GameId;
  displayName: string;
  /** Where the card data and pictures come from, credited in the app (see LegalFooter). */
  dataSource: { name: string; url: string };
  finishes: readonly Choice[];
  /**
   * What the game calls the finish a batch can ask for on every card ("Foil"
   * for Magic), for the batch setting, the review's toggle and the totals.
   * `isFoil` says which finishes are of that kind.
   */
  foilLabel: string;
  /**
   * Names may end in a mark printed as a logo that OCR can't read (Pokémon's
   * "ex", "V", "VMAX"), given in the name dictionary as faces without it.
   * Title candidates that read the same are then told apart by the artwork
   * alone (identify.ts).
   */
  logoNames?: boolean;
  /**
   * The index holds a card once per language, each printing with the same
   * artwork (Pokémon's English, Japanese and Korean). Neither the art nor an
   * English OCR of a Japanese title tells them apart, so the batch's language
   * says which printing a scan is (identify.ts).
   */
  languagePrintings?: boolean;
  /**
   * Finishes are rarities (Yu-Gi-Oh!): a printing can come in many, none of
   * them the obvious one, so a card's finish is always named, the review
   * offers a choice of them, and the batch setting picks the highest or the
   * lowest where a printing has several.
   */
  rarityFinishes?: boolean;
  languages: readonly Choice[];
  conditions: readonly Choice[];
  defaultLang: string;
  defaultCondition: string;
  extraColumns: readonly ExtraColumn[];
  exportFormats: readonly ExportFormat[];
  formatExportLine: (row: ExportRow, style: LineStyle) => string;
  regions: CardRegions;
  /** Reads set, number and language out of the OCR text of the collector line's rows. Null when there is nothing useful. */
  parseCollectorLine: (lines: readonly string[]) => CollectorReading | null;
  /** How well a reading fits a printing, knowing how this game prints codes on promos and reprints. */
  matchCollector: (reading: CollectorReading, printing: Pick<Printing, 'set' | 'number'> & Partial<Pick<Printing, 'attrs'>>) => CollectorMatch;
  /**
   * A small score for how common this kind of printing is in a collection (0
   * for a normal one, about -0.1 for a promo), which breaks ties between
   * printings that look and read the same.
   */
  printingPrior: (printing: Pick<Printing, 'set' | 'number'>) => number;
  /**
   * The finish a scanned card is added with: the plain one when the printing
   * has it, or a foil one when the batch says every card is foil (or the
   * printing only comes that way).
   */
  defaultFinish: (printing: Pick<Printing, 'finishes'>, foil: boolean) => string;
  /** Whether a finish is one of the foil kinds, for the "everything is foil" setting and the F key. */
  isFoil: (finish: string) => boolean;
  /** A lighter picture than `Printing.image`, for lists. Without it, lists show `image` itself. */
  thumbnailUrl?: (imageUrl: string) => string;
  /**
   * Every set a batch locked to these sets (lower-case codes) takes cards
   * from: the sets themselves, and sets whose cards come in the same packs
   * (tokens). Without it, only the sets themselves.
   */
  lockedSets?: (codes: readonly string[]) => string[];
  /**
   * The printings the speed test reads (recognize/speedTest.ts), a spread of
   * the game's frames, by name, set code and collector number. Without it the
   * speed test has nothing to read.
   */
  speedCards?: readonly { name: string; set: string; number: string }[];
}
