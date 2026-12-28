import { describe, expect, it } from 'vitest';
import type { ExportContext, ExportRow } from '../../export/types';
import type { Printing } from '../types';
import { yugiohDefaultFinish } from './adapter';
import { deckPartOf, formatYugiohExportLine, ydkDeck, ygoprodeckCsv } from './exports';
import { byRarity, isFoilRarity, rarityCode, rarityLabel } from './rarities';

const printing = (over: Partial<Printing> & { type?: string; passcode?: string } = {}): Printing => {
  const { type = 'Normal Monster', passcode = '89631139', ...rest } = over;
  return {
    id: `${passcode}-LOB-001`,
    name: 'Blue-Eyes White Dragon',
    set: 'lob',
    setName: 'Legend of Blue Eyes White Dragon',
    number: '001',
    code: 'LOB-001',
    finishes: ['ultra-rare'],
    lang: 'en',
    attrs: { passcode, type },
    ...rest,
  };
};
const row = (p: Printing, qty = 1, over: Partial<ExportRow> = {}): ExportRow => ({
  qty,
  name: p.name,
  exportName: p.exportName ?? p.name,
  printing: p,
  finish: p.finishes[0]!,
  lang: 'en',
  condition: 'NM',
  reference: p,
  addedAt: '2026-12-27T00:00:00.000Z',
  ...over,
});
const context: ExportContext = { batchName: 'Test', createdAt: '2026-12-27', generatedAt: '2026-12-27', groupBy: 'printing', extraColumnIds: [] };

const fusion = printing({ name: 'Blue-Eyes Ultimate Dragon', type: 'Fusion Monster', passcode: '23995346', number: '000', code: 'BPT-009' });
const token = printing({ name: 'Token', type: 'Token', passcode: '73915052' });

describe('Yu-Gi-Oh! export lines', () => {
  it('writes the printed code', () => {
    expect(formatYugiohExportLine(row(printing(), 2), 'plain')).toBe('2 Blue-Eyes White Dragon');
    expect(formatYugiohExportLine(row(printing(), 2), 'detailed')).toBe('2 Blue-Eyes White Dragon (LOB-001)');
  });
});

describe('ydkDeck', () => {
  it('lists passcodes once per copy, the Extra Deck apart, without tokens', () => {
    expect(ydkDeck.render([row(printing(), 2), row(fusion), row(token)], context)).toBe(
      ['#created by Manifest', '#main', '89631139', '89631139', '#extra', '23995346', '!side', ''].join('\n'),
    );
  });

  it('knows where each kind of card starts', () => {
    const part = (type: string) => deckPartOf({ attrs: { type } });
    expect(['Effect Monster', 'Spell Card', 'Trap Card', 'Pendulum Effect Monster'].map(part)).toEqual(['main', 'main', 'main', 'main']);
    expect(['Fusion Monster', 'Synchro Tuner Monster', 'XYZ Pendulum Effect Monster', 'Link Monster'].map(part)).toEqual(['extra', 'extra', 'extra', 'extra']);
    expect(['Token', 'Skill Card'].map(part)).toEqual(['none', 'none']);
  });
});

describe('ygoprodeckCsv', () => {
  it("writes YGOPRODeck's columns", () => {
    expect(ygoprodeckCsv(rarityLabel).render([row(printing(), 3)], context)).toBe(
      'cardname,cardq,cardid,cardrarity,cardcondition,card_edition,cardset,cardcode\n' +
        'Blue-Eyes White Dragon,3,89631139,Ultra Rare,NM,,Legend of Blue Eyes White Dragon,LOB-001\n',
    );
  });
});

describe('rarities', () => {
  it('names and orders them, commonest first', () => {
    expect(rarityCode("Collector's Rare")).toBe('collectors-rare');
    expect(rarityLabel('collectors-rare')).toBe("Collector's Rare");
    expect(['starlight-rare', 'common', 'super-rare', 'rare'].sort(byRarity)).toEqual(['common', 'rare', 'super-rare', 'starlight-rare']);
  });

  it('gives one it has never heard of a readable name, last', () => {
    expect(rarityLabel(rarityCode('Overframe Rare'))).toBe('Overframe Rare');
    expect(['overframe-rare', 'starlight-rare'].sort(byRarity)).toEqual(['starlight-rare', 'overframe-rare']);
  });

  it('counts the foil ones', () => {
    expect(['common', 'rare', 'super-rare', 'secret-rare'].map(isFoilRarity)).toEqual([false, false, true, true]);
  });

  it('takes the lowest or the highest of a code that comes in several', () => {
    const finishes = ['super-rare', 'secret-rare', 'quarter-century-secret-rare'];
    expect(yugiohDefaultFinish({ finishes }, false)).toBe('super-rare');
    expect(yugiohDefaultFinish({ finishes }, true)).toBe('quarter-century-secret-rare');
  });
});
