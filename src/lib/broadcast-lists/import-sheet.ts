/**
 * Excel / CSV / pasted text → customers for a broadcast list.
 *
 * Pure (no Supabase, no DOM) so the rules that decide which number a
 * message goes to are unit-tested.
 */

import { parseTagCell } from '@/lib/contacts/parse-contact-csv';
import {
  isValidE164,
  parseInternationalPhone,
} from '@/lib/whatsapp/phone-utils';

export interface DialCode {
  /** ISO country, used for the display name. */
  country: string;
  code: string;
  /** Longest local number there, without the country code. */
  localMax: number;
}

export const DIAL_CODES: DialCode[] = [
  { country: 'QA', code: '974', localMax: 8 },
  { country: 'AE', code: '971', localMax: 9 },
  { country: 'SA', code: '966', localMax: 9 },
  { country: 'KW', code: '965', localMax: 8 },
  { country: 'BH', code: '973', localMax: 8 },
  { country: 'OM', code: '968', localMax: 8 },
  { country: 'EG', code: '20', localMax: 10 },
  { country: 'JO', code: '962', localMax: 9 },
  { country: 'LB', code: '961', localMax: 8 },
  { country: 'IN', code: '91', localMax: 10 },
  { country: 'PK', code: '92', localMax: 10 },
  { country: 'BD', code: '880', localMax: 10 },
  { country: 'LK', code: '94', localMax: 9 },
  { country: 'NP', code: '977', localMax: 10 },
  { country: 'PH', code: '63', localMax: 10 },
  { country: 'TR', code: '90', localMax: 10 },
  { country: 'GB', code: '44', localMax: 10 },
  { country: 'US', code: '1', localMax: 10 },
  { country: 'DE', code: '49', localMax: 11 },
  { country: 'FR', code: '33', localMax: 9 },
  { country: 'ES', code: '34', localMax: 9 },
  { country: 'PT', code: '351', localMax: 9 },
  { country: 'BR', code: '55', localMax: 11 },
  { country: 'KR', code: '82', localMax: 10 },
];

/** Shortest local number we accept, to tell "974…" the code from "974…" the digits. */
const LOCAL_MIN = 7;

/**
 * A spreadsheet phone cell → `+<digits>`, or null when it can't be one.
 *
 * Excel drops the leading `+`, so unlike the single-customer form this
 * can't insist on it (issue #586). A number without `+` or `00` is read
 * in the country the person picked:
 *   - already starts with that country's code → kept
 *   - longer than any local number there → it carries another code
 *   - otherwise → a local number, and gets the country's code
 */
export function toInternationalPhone(
  raw: string,
  country: DialCode,
): string | null {
  const compact = raw.trim().replace(/[\s().\-\u200e\u200f\u202a-\u202e]/g, '');
  const explicit = compact.startsWith('00') ? `+${compact.slice(2)}` : compact;
  if (explicit.startsWith('+')) {
    const digits = parseInternationalPhone(explicit);
    return digits ? `+${digits}` : null;
  }
  if (!/^\d+$/.test(compact)) return null;

  const digits = compact.replace(/^0+/, '');
  if (
    digits.startsWith(country.code) &&
    digits.length - country.code.length >= LOCAL_MIN
  ) {
    return isValidE164(digits) ? `+${digits}` : null;
  }
  if (digits.length > country.localMax) {
    return isValidE164(digits) ? `+${digits}` : null;
  }
  if (digits.length < LOCAL_MIN) return null;
  return `+${country.code}${digits}`;
}

export type SheetTable = string[][];

/** Any spreadsheet cell → text. Whole numbers keep every digit. */
export function cellToText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).trim();
}

/** Drops empty rows, and pads rows to the header's width. */
export function toTable(rows: readonly (readonly unknown[])[]): SheetTable {
  const text = rows
    .map((row) => row.map(cellToText))
    .filter((row) => row.some((cell) => cell !== ''));
  const width = Math.max(0, ...text.map((row) => row.length));
  return text.map((row) => [
    ...row,
    ...Array<string>(width - row.length).fill(''),
  ]);
}

/** RFC 4180 CSV, with the `;` and tab separators Excel also writes. */
export function parseCsv(input: string): SheetTable {
  const text = input.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const separator = [',', ';', '\t'].reduce((best, candidate) =>
    firstLine.split(candidate).length > firstLine.split(best).length
      ? candidate
      : best,
  );
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (char === '"') {
      quoted = true;
    } else if (char === separator) {
      row.push(cell);
      cell = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += char;
  }
  row.push(cell);
  rows.push(row);
  return toTable(rows);
}

export interface ColumnMap {
  /** Column index per field; -1 = not in the file. */
  phone: number;
  name: number;
  email: number;
  company: number;
  tags: number;
  list: number;
  /** custom_fields.id → column index. */
  custom: Record<string, number>;
}

const HEADER_NAMES: Record<Exclude<keyof ColumnMap, 'custom'>, string[]> = {
  phone: [
    'phone',
    'phonenumber',
    'mobile',
    'mobilenumber',
    'whatsapp',
    'whatsappnumber',
    'number',
    'contactnumber',
    'tel',
    'telephone',
  ],
  name: ['name', 'fullname', 'customername', 'customer', 'firstname'],
  email: ['email', 'emailaddress', 'mail'],
  company: ['company', 'companyname', 'organization', 'organisation'],
  tags: ['tags', 'tag', 'labels'],
  list: ['broadcastlistname', 'broadcastlist', 'listname', 'list'],
};

const headerKey = (header: string) =>
  header.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Match the file's headers to our fields, so most files need no mapping. */
export function guessColumns(
  headers: readonly string[],
  customFields: readonly { id: string; field_name: string }[] = [],
): ColumnMap {
  const keys = headers.map(headerKey);
  const find = (names: string[]) => {
    for (const name of names) {
      const index = keys.indexOf(name);
      if (index >= 0) return index;
    }
    return -1;
  };
  const map: ColumnMap = {
    phone: find(HEADER_NAMES.phone),
    name: find(HEADER_NAMES.name),
    email: find(HEADER_NAMES.email),
    company: find(HEADER_NAMES.company),
    tags: find(HEADER_NAMES.tags),
    list: find(HEADER_NAMES.list),
    custom: {},
  };
  const used = new Set([
    map.phone,
    map.name,
    map.email,
    map.company,
    map.tags,
    map.list,
  ]);
  for (const field of customFields) {
    const index = keys.indexOf(headerKey(field.field_name));
    if (index >= 0 && !used.has(index)) map.custom[field.id] = index;
  }
  return map;
}

export interface ImportRow {
  phone: string;
  name?: string;
  email?: string;
  company?: string;
  tagNames: string[];
  /** List names, usually one. A repeated number can name several. */
  lists: string[];
  custom: Record<string, string>;
}

export interface ImportRows {
  rows: ImportRow[];
  /** Repeats of a number already in the file. */
  duplicates: number;
  /** Rows without a usable phone number. */
  invalid: number;
}

/**
 * Table rows (without the header) → one entry per phone number.
 * `defaultList` is used for rows whose list column is empty or absent.
 */
export function buildImportRows(
  body: SheetTable,
  map: ColumnMap,
  country: DialCode,
  defaultList: string,
): ImportRows {
  const byPhone = new Map<string, ImportRow>();
  let duplicates = 0;
  let invalid = 0;
  const cell = (row: string[], index: number) =>
    index >= 0 ? (row[index] ?? '').trim() : '';

  for (const row of body) {
    const phone = toInternationalPhone(cell(row, map.phone), country);
    if (!phone) {
      invalid++;
      continue;
    }
    const list = cell(row, map.list) || defaultList.trim();
    const existing = byPhone.get(phone);
    if (existing) {
      duplicates++;
      if (list && !existing.lists.some((l) => sameListName(l, list))) {
        existing.lists.push(list);
      }
      continue;
    }
    const custom: Record<string, string> = {};
    for (const [fieldId, index] of Object.entries(map.custom)) {
      const value = cell(row, index);
      if (value) custom[fieldId] = value;
    }
    byPhone.set(phone, {
      phone,
      name: cell(row, map.name) || undefined,
      email: cell(row, map.email) || undefined,
      company: cell(row, map.company) || undefined,
      tagNames: parseTagCell(cell(row, map.tags)),
      lists: list ? [list] : [],
      custom,
    });
  }
  return { rows: [...byPhone.values()], duplicates, invalid };
}

export const listNameKey = (name: string) => name.trim().toLowerCase();

export function sameListName(a: string, b: string): boolean {
  return listNameKey(a) === listNameKey(b);
}

/**
 * Pasted numbers, one per line, optionally with a name on either side:
 * "+974 5550 0101", "55500101, Maryam", "Maryam 55500101".
 */
export function parsePastedNumbers(text: string): SheetTable {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      const parts = line
        .split(/[,;\t]/)
        .map((part) => part.trim())
        .filter(Boolean);
      const isPhone = (part: string) => /^[+\d][\d\s().-]{5,}$/.test(part);
      // "555…, 556…, 557…" on one line.
      if (parts.length > 1 && parts.every(isPhone)) {
        return parts.map((phone) => [phone, '']);
      }
      if (parts.length > 1) {
        const phone = parts.find(isPhone) ?? '';
        return [[phone, parts.filter((part) => part !== phone).join(' ')]];
      }
      const match = line.match(/\+?\d[\d\s().-]{5,}\d/);
      if (!match) return [['', line]];
      return [[match[0], line.replace(match[0], '').trim()]];
    });
}

export const PASTED_COLUMNS: ColumnMap = {
  phone: 0,
  name: 1,
  email: -1,
  company: -1,
  tags: -1,
  list: -1,
  custom: {},
};
