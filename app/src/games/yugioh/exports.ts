/**
 * Yu-Gi-Oh! exports: the deck file every simulator and deck site reads
 * (.ydk), and YGOPRODeck's collection CSV. Both name a card by its passcode,
 * the eight digits printed at the bottom left.
 */
import { toCsv } from '../../export/csv';
import type { ExportFormat, ExportRow, LineStyle } from '../../export/types';
import type { Printing } from '../types';

/** `3 Dark Magician` plain; `3 Dark Magician (LOB-EN005)` detailed. */
export function formatYugiohExportLine(row: ExportRow, style: LineStyle): string {
  const plain = `${row.qty} ${row.exportName}`;
  return style === 'plain' || !row.printing ? plain : `${plain} (${printedCode(row.printing)})`;
}

const printedCode = (printing: Printing) => printing.code ?? `${printing.set.toUpperCase()}-${printing.number}`;

const passcodeOf = (printing: Printing) => String(printing.attrs?.passcode ?? '');

/** Fusion, Synchro, Xyz and Link Monsters start in the Extra Deck; tokens and Skill Cards in no deck. */
type DeckPart = 'main' | 'extra' | 'none';
export function deckPartOf(printing: Pick<Printing, 'attrs'>): DeckPart {
  const type = String(printing.attrs?.type ?? '');
  if (/\b(token|skill)\b/i.test(type)) return 'none';
  return /\b(fusion|synchro|xyz|link)\b/i.test(type) ? 'extra' : 'main';
}

/** One passcode a line, once per copy, in the deck part the card belongs to. */
export const ydkDeck: ExportFormat = {
  id: 'ydk',
  label: 'Deck file (.ydk)',
  extension: 'ydk',
  mimeType: 'text/plain',
  supportsGrouping: false,
  supportsExtraColumns: false,
  note: 'For YGOPRODeck, EDOPro, Master Duel tools and most deck builders. Cards only, without set or rarity; tokens and Skill Cards are left out.',
  render(rows: ExportRow[]): string {
    const lines = (part: DeckPart) =>
      rows.filter((row) => deckPartOf(row.reference) === part && passcodeOf(row.reference)).flatMap((row) => Array<string>(row.qty).fill(passcodeOf(row.reference)));
    return ['#created by Manifest', '#main', ...lines('main'), '#extra', ...lines('extra'), '!side', ''].join('\n');
  },
};

/**
 * YGOPRODeck's collection CSV, with the columns of the collections it exports
 * (tests/fixtures/formats/README.md). The edition isn't scanned, so it stays empty.
 */
export function ygoprodeckCsv(finishLabel: (finish: string) => string): ExportFormat {
  return {
    id: 'ygoprodeck-csv',
    label: 'YGOPRODeck collection CSV',
    extension: 'csv',
    mimeType: 'text/csv',
    supportsGrouping: true,
    supportsExtraColumns: false,
    note: "YGOPRODeck's own collection columns. The edition is left empty, and nobody has imported a file from here into the site yet. Grouping by name leaves the printing columns empty.",
    render(rows: ExportRow[]): string {
      const header = ['cardname', 'cardq', 'cardid', 'cardrarity', 'cardcondition', 'card_edition', 'cardset', 'cardcode'];
      const lines = rows.map((row) => [
        row.exportName,
        row.qty,
        passcodeOf(row.reference),
        row.finish ? finishLabel(row.finish) : '',
        row.condition ?? '',
        '',
        row.printing?.setName ?? '',
        row.printing ? printedCode(row.printing) : '',
      ]);
      return toCsv(header, lines);
    },
  };
}
