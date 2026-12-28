/**
 * Yu-Gi-Oh! set codes, printed under the picture on the right (at the bottom
 * left on Pendulum Monsters):
 *
 *   LOB-EN001      set, region (two letters, English here), number
 *   LOB-E001       one-letter regions, on older European cards
 *   LOB-001        no region, on older North American cards
 *   SS04-ENV01     a letter where the first digit is, one for each deck in a box
 *   ROTD-ENSE1     two letters and a digit, in a special edition
 *   SR01-ENTKN     a token, without a number
 *
 * One code names a card exactly, so it is the strongest signal there is.
 * Numbers are keyed as the shared collector index keys them
 * (collectorIndex.ts): "EN001" is "1" there.
 */
import type { CollectorMatch, CollectorReading } from '../adapter';
import { setCodeDistance } from '../setCodes';
import type { Printing } from '../types';

/** Printed region codes and the language they stand for. AE is Asian English; E and A are European and Oceanian English. */
const REGIONS: Readonly<Record<string, string>> = {
  EN: 'en',
  E: 'en',
  A: 'en',
  AE: 'en',
  FR: 'fr',
  F: 'fr',
  C: 'fr',
  DE: 'de',
  G: 'de',
  IT: 'it',
  I: 'it',
  PT: 'pt',
  P: 'pt',
  SP: 'es',
  S: 'es',
  JP: 'ja',
  JA: 'ja',
  J: 'ja',
  KR: 'ko',
  K: 'ko',
};

/** Letters OCR gives for digits, in a place where only digits belong. */
const AS_DIGIT: Readonly<Record<string, string>> = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', S: '5', B: '8', Z: '2', G: '6' };
const DIGITLIKE = '0-9OQDUILTSBZG';
const digitsOf = (text: string) => [...text].map((c) => AS_DIGIT[c] ?? c).join('');

/** Two-letter regions as OCR misreads them. */
const REGION_MISREADS: Readonly<Record<string, string>> = { FN: 'EN', EH: 'EN', EM: 'EN', BN: 'EN', LN: 'EN', CN: 'EN', '6N': 'EN', '8N': 'EN', EW: 'EN', OE: 'DE', '0E': 'DE', '1T': 'IT', LT: 'IT', '5P': 'SP' };

/** The set's two to five characters, a hyphen, and everything after it. */
const CODE = /([A-Z0-9]{2,5})-([A-Z0-9]{2,6})/g;
/** The same without its hyphen, which is short and faint: only a region of two letters tells where the set ends. */
const JOINED = new RegExp(`([A-Z0-9]{3,4})((?:EN|FR|DE|IT|PT|SP|JP|KR|AE)[A-Z0-9][${DIGITLIKE}]{2})(?![A-Z0-9])`);

/**
 * What follows the region: three digits (two in a few old sets), or a letter
 * or two of the set's own and the rest in digits ("A01" in a box of several
 * decks, "SE1" in a special edition).
 */
const PLAIN = new RegExp(`^(?:[0-9OQDUILTZ][${DIGITLIKE}]{2}|\\d\\d)$`);
const LETTERED = new RegExp(`^([A-Z])([${DIGITLIKE}]{2})$`);
const DOUBLE_LETTERED = /^(SE|SP|DE|PP|AS|BS|CS|SS|SV|GV|AE|PL)([0-9OIL])$/;

interface Position {
  region: string;
  /** Every way to read it: "O01" is 001 and O01. */
  numbers: string[];
}

function readPosition(text: string): Position | null {
  const two = text.slice(0, 2);
  const known = REGIONS[two] ? two : REGION_MISREADS[two];
  const starts = known ? [{ region: known, rest: text.slice(2) }] : [];
  if (REGIONS[text[0]!]) starts.push({ region: text[0]!, rest: text.slice(1) });
  starts.push({ region: '', rest: text });
  for (const { region, rest } of starts) {
    if (!/[0-9O]/.test(rest)) continue;
    const readings: string[] = [];
    if (PLAIN.test(rest)) readings.push(digitsOf(rest));
    const lettered = region.length === 1 ? null : (LETTERED.exec(rest) ?? DOUBLE_LETTERED.exec(rest));
    // No set letters its cards Q, U or Z: there it is a digit misread.
    if (lettered && !/[QUZ]/.test(lettered[1]!)) readings.push(digitsOf(lettered[2]!));
    if (readings.length === 0) continue;
    return { region, numbers: [...new Set(readings.map((digits) => String(Number(digits))))] };
  }
  return null;
}

/** Put between the readings of one code in CollectorReading.text. */
const BETWEEN = ' / ';

/**
 * Each line is one reading of the same code (another crop, another rendering).
 * The set and number come from the first that spells a whole code; all of them
 * are kept as text, which matchYugiohSetCode compares with a printing's code.
 */
export function parseYugiohSetCode(lines: readonly string[]): CollectorReading | null {
  const texts = lines.map((line) => line.replace(/\s+/g, ' ').trim().toUpperCase()).filter((line) => line.replace(/[^A-Z0-9]/g, '').length >= 3);
  if (texts.length === 0) return null;
  const reading: CollectorReading = { numbers: [], sets: [], text: texts.join(BETWEEN), wholeCode: true };
  const take = (set: string, position: Position | null) => {
    if (!position) return;
    if (!reading.sets.includes(set)) reading.sets.push(set);
    for (const number of position.numbers) if (!reading.numbers.includes(number)) reading.numbers.push(number);
    const lang = REGIONS[position.region];
    if (lang) reading.lang ??= lang;
  };
  for (const text of texts) {
    // The code is one word: spaces OCR put into it go, and every dash or dot between its halves is a hyphen.
    const upper = text.replace(/\s*[-–—~_.:=•*]+\s*/g, '-');
    for (const candidate of [upper, upper.replace(/ /g, '')]) {
      for (const [, set, position] of candidate.matchAll(CODE)) take(set!, readPosition(position!));
      if (reading.numbers.length === 0) {
        const joined = JOINED.exec(candidate);
        if (joined) take(joined[1]!, readPosition(joined[2]!));
      }
      if (reading.numbers.length > 0) return reading;
    }
  }
  return reading;
}

/** "EN001" → EN and 001, "E001" → E and 001, "ENA01" → EN and A01, "001" → no region. */
export function splitRegion(number: string): { region: string; rest: string } {
  const [, two, afterTwo] = /^([A-Z]{2})(.+)$/.exec(number) ?? [];
  if (two && REGIONS[two]) return { region: two, rest: afterTwo! };
  const [, one, digits] = /^([A-Z])(\d+)$/.exec(number) ?? [];
  return one && REGIONS[one] ? { region: one, rest: digits! } : { region: '', rest: number };
}

/** Characters OCR takes for one another in this small serif print, seen on real scans. */
const MISREADS: readonly string[] = ['0OQDUC', '1ILT', '2Z7', '3S8', '5S', '6G', '4A', '8B', '9G', 'EFL', 'BR', 'MN', 'HN', 'CG', 'UV', 'KX'];
const misread = (a: string, b: string) => MISREADS.some((group) => group.includes(a) && group.includes(b));
/** What a digit is nearly always read as. */
const SAME: Readonly<Record<string, string>> = { '0': 'OQD', '1': 'IL' };

const swapCost = (read: string, actual: string): number => {
  if (read === actual) return 0;
  if (SAME[actual]?.includes(read)) return 0.05;
  if (actual === '-') return 0.5;
  return misread(read, actual) ? 0.34 : 1;
};
/** The hyphen is short and faint: it often goes missing. */
const lossCost = (actual: string) => (actual === '-' ? 0.2 : 1);
/** A letter broken into two, or a speck of the pattern. */
const EXTRA_COST = 1;

/** What it takes to read `code` somewhere in `text`: 0 when it is there as printed. */
export function codeCost(text: string, code: string): number {
  let previous = new Float32Array(text.length + 1); // The code may start anywhere.
  for (const actual of code) {
    const row = new Float32Array(text.length + 1);
    row[0] = previous[0]! + lossCost(actual);
    for (let i = 1; i <= text.length; i++) {
      row[i] = Math.min(previous[i]! + lossCost(actual), row[i - 1]! + EXTRA_COST, previous[i - 1]! + swapCost(text[i - 1]!, actual));
    }
    previous = row;
  }
  return Math.min(...previous);
}

/** The regions a card in another language prints where the English one has EN; the index has only the English one. */
const TRANSLATED = ['FR', 'DE', 'IT', 'SP', 'PT'];
/**
 * A code in another language is found by its English printing, a little less
 * surely than by one of its own. Some Portuguese ones are in the index: the
 * printing itself must win clearly there.
 */
const translatedCost = (region: string) => (region === 'PT' ? 1 : 0.15);

function printingCost(text: string, printing: Pick<Printing, 'set' | 'number'>): number {
  const set = printing.set.toUpperCase();
  const { region, rest } = splitRegion(printing.number.toUpperCase());
  const own = codeCost(text, `${set}-${printing.number.toUpperCase()}`);
  if (region !== 'EN' || own < 0.15) return own;
  return Math.min(own, ...TRANSLATED.map((other) => translatedCost(other) + codeCost(text, `${set}-${other}${rest}`)));
}

/** Up to here the code was read, but for its hyphen or a look-alike… */
const READ = 0.6;
/** …and up to here most of it. */
const NEARLY_READ = 1.4;
/** Evidence for a code read exactly (as much as Magic's set and number), and what each misread character takes off it. */
const EXACT_SCORE = 1.6;
const COST_PER_CHARACTER = 1;
/** Nothing of this printing's code was read. */
const NO_MATCH = -0.9;

/**
 * How a reading fits a printing. The code is one string that names the
 * printing exactly, and a name has a few printings whose codes differ in
 * several characters: so even a reading with characters wrong or missing tells
 * them apart, by how much of each code it holds.
 */
export function matchYugiohSetCode(reading: CollectorReading, printing: Pick<Printing, 'set' | 'number'>): CollectorMatch {
  // Asked about a set alone, for looking up its cards by number.
  if (!printing.number) {
    const distance = Math.min(...reading.sets.map((read) => (read.length === printing.set.length ? setCodeDistance(read, printing.set) : 2)));
    return { number: 'unread', set: distance === 0 ? 'exact' : distance <= 0.7 ? 'close' : 'conflict', score: 0 };
  }
  const cost = Math.min(...reading.text.split(BETWEEN).map((text) => printingCost(text.replace(/ /g, ''), printing)));
  const score = Math.max(NO_MATCH, EXACT_SCORE - COST_PER_CHARACTER * cost);
  if (cost <= READ) return { number: 'exact', set: 'exact', score };
  if (cost <= NEARLY_READ) return { number: 'close', set: 'close', score };
  return { number: 'conflict', set: 'conflict', score };
}

/** No printing is much commoner than another of the same name and look: the set code decides. */
export function yugiohPrintingPrior(): number {
  return 0;
}
