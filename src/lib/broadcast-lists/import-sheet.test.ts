import { describe, expect, it } from 'vitest';

import {
  buildImportRows,
  cellToText,
  DIAL_CODES,
  guessColumns,
  parseCsv,
  parsePastedNumbers,
  PASTED_COLUMNS,
  toInternationalPhone,
  toTable,
} from './import-sheet';

const code = (country: string) => DIAL_CODES.find((c) => c.country === country)!;
const QA = code('QA');

describe('toInternationalPhone', () => {
  it.each([
    ['+974 5550 0101', '+97455500101'],
    ['0097455500101', '+97455500101'],
    ['97455500101', '+97455500101'],
    ['5550 0101', '+97455500101'],
    ['055500101', '+97455500101'],
    // A local number that happens to begin with the country code.
    ['97455501', '+97497455501'],
    // Longer than a Qatari number, so it carries its own code.
    ['41765550101', '+41765550101'],
    ['+44 7700 900123', '+447700900123'],
  ])('%s → %s', (raw, expected) => {
    expect(toInternationalPhone(raw, QA)).toBe(expected);
  });

  it('uses the picked country for local numbers', () => {
    expect(toInternationalPhone('0501234567', code('AE'))).toBe('+971501234567');
    expect(toInternationalPhone('4155550101', code('US'))).toBe('+14155550101');
  });

  it.each(['', 'n/a', '12345', '5550x101', '+123', '1234567890123456'])(
    'refuses %j',
    (raw) => {
      expect(toInternationalPhone(raw, QA)).toBeNull();
    },
  );
});

describe('reading files', () => {
  it('keeps every digit of a numeric phone cell', () => {
    expect(cellToText(97455500101)).toBe('97455500101');
  });

  it('drops empty rows and pads short ones', () => {
    expect(toTable([['Name', 'Phone'], [null, null], ['Maryam']])).toEqual([
      ['Name', 'Phone'],
      ['Maryam', ''],
    ]);
  });

  it('reads quoted commas, quotes and line breaks', () => {
    expect(parseCsv('\uFEFFName,Phone\r\n"Sample, ""M""\nTest",555\r\n')).toEqual([
      ['Name', 'Phone'],
      ['Sample, "M"\nTest', '555'],
    ]);
  });

  it('reads the semicolon files Excel writes in some regions', () => {
    expect(parseCsv('Name;Phone\nOmar;55500101')).toEqual([
      ['Name', 'Phone'],
      ['Omar', '55500101'],
    ]);
  });
});

describe('guessColumns', () => {
  it('matches common headers and custom fields', () => {
    const map = guessColumns(
      ['Full Name', 'Phone number', 'Broadcast List Name', 'Language', 'Other'],
      [
        { id: 'f1', field_name: 'language' },
        { id: 'f2', field_name: 'City' },
      ],
    );
    expect(map).toMatchObject({ name: 0, phone: 1, list: 2, tags: -1 });
    expect(map.custom).toEqual({ f1: 3 });
  });
});

describe('buildImportRows', () => {
  const map = guessColumns(['Name', 'Phone', 'List', 'Tags']);

  it('merges a repeated number and keeps both of its lists', () => {
    const result = buildImportRows(
      [
        ['Maryam', '55500101', 'Eid', 'vip, new'],
        ['Maryam again', '+974 5550 0101', 'Summer', ''],
        ['Omar', '55500102', '', ''],
        ['No phone', '', '', ''],
      ],
      map,
      QA,
      'Default',
    );
    expect(result.duplicates).toBe(1);
    expect(result.invalid).toBe(1);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toMatchObject({
      name: 'Maryam',
      lists: ['Eid', 'Summer'],
      tagNames: ['vip', 'new'],
    });
    expect(result.rows[1].lists).toEqual(['Default']);
  });
});

describe('parsePastedNumbers', () => {
  it('reads numbers with or without names', () => {
    const table = parsePastedNumbers(
      '+974 5550 0101\n55500102, Omar\nLina 55500103\n55500104, 55500105\nhello',
    );
    const { rows, invalid } = buildImportRows(table, PASTED_COLUMNS, QA, 'A');
    expect(rows.map((r) => [r.phone, r.name])).toEqual([
      ['+97455500101', undefined],
      ['+97455500102', 'Omar'],
      ['+97455500103', 'Lina'],
      ['+97455500104', undefined],
      ['+97455500105', undefined],
    ]);
    expect(invalid).toBe(1);
  });
});
