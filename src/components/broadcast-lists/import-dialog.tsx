'use client';

/**
 * Import customers into broadcast lists: from an Excel or CSV file whose
 * columns are matched to our fields, or from numbers pasted in.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, Download, FileSpreadsheet, Loader2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/hooks/use-auth';
import {
  buildImportRows,
  DIAL_CODES,
  guessColumns,
  parseCsv,
  parsePastedNumbers,
  PASTED_COLUMNS,
  toTable,
  type ColumnMap,
  type ImportRows,
  type SheetTable,
} from '@/lib/broadcast-lists/import-sheet';
import { importIntoLists, type ImportOutcome } from '@/lib/broadcast-lists/store';
import { createClient } from '@/lib/supabase/client';
import { cn } from '@/lib/utils';
import type { CustomField } from '@/types';

export const SAMPLE_FILE = '/samples/broadcast-list-sample.xlsx';
const DIAL_CODE_KEY = 'wacrm.import.country';

const selectClass =
  'border-input bg-background text-foreground focus-visible:ring-ring h-9 w-full rounded-lg border px-2.5 text-sm outline-none focus-visible:ring-2';

interface Sheet {
  name: string;
  table: SheetTable;
}

interface ImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Start on the paste box instead of the file picker. */
  paste: boolean;
  /** The list that is open, offered as the default target. */
  listName: string;
  /** Existing list names, suggested while typing. */
  listNames: string[];
  onImported: (outcome: ImportOutcome) => void;
}

export function ImportDialog({ open, onOpenChange, ...rest }: ImportDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-popover text-popover-foreground flex max-h-[min(90dvh,44rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        {/* Mounted per opening, so every import starts clean. */}
        {open && <ImportBody {...rest} close={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function ImportBody({
  paste: startWithPaste,
  listName,
  listNames,
  onImported,
  close,
}: Omit<ImportDialogProps, 'open' | 'onOpenChange'> & { close: () => void }) {
  const t = useTranslations('BroadcastLists.import');
  const locale = useLocale();
  const { user, accountId, canEditSettings } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);

  const [paste, setPaste] = useState(startWithPaste);
  const [pasted, setPasted] = useState('');
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [customFields, setCustomFields] = useState<CustomField[]>([]);
  const [target, setTarget] = useState(listName);
  const [country, setCountry] = useState(
    () =>
      DIAL_CODES.find((c) => c.country === localStorage.getItem(DIAL_CODE_KEY)) ??
      DIAL_CODES[0],
  );
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void createClient()
      .from('custom_fields')
      .select('*')
      .order('field_name')
      .then(({ data }) => setCustomFields((data as CustomField[]) ?? []));
  }, []);

  const sheet = sheets[sheetIndex];
  const headers = sheet?.table[0] ?? [];
  const countryName = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: 'region' });
    return (code: string) => names.of(code) ?? code;
  }, [locale]);

  const result: ImportRows | null = useMemo(() => {
    if (paste) {
      return pasted.trim()
        ? buildImportRows(parsePastedNumbers(pasted), PASTED_COLUMNS, country, target)
        : null;
    }
    if (!sheet || !map || map.phone < 0) return null;
    return buildImportRows(sheet.table.slice(1), map, country, target);
  }, [paste, pasted, sheet, map, country, target]);

  const withoutList = result?.rows.some((row) => row.lists.length === 0) ?? false;
  const longName = result?.rows.some((row) => row.lists.some((l) => l.length > 100)) ?? false;
  const canImport = !!result && result.rows.length > 0 && !withoutList && !longName;

  function pickSheet(all: Sheet[], index: number) {
    setSheets(all);
    setSheetIndex(index);
    setMap(guessColumns(all[index].table[0], customFields));
  }

  async function readFile(file: File | undefined) {
    if (!file) return;
    setReading(true);
    try {
      let all: Sheet[];
      if (/\.xlsx$/i.test(file.name)) {
        // Only loaded when someone actually imports a workbook.
        const { default: readXlsxFile } = await import('read-excel-file/browser');
        all = (await readXlsxFile(file)).map((s) => ({
          name: s.sheet,
          table: toTable(s.data),
        }));
      } else if (/\.csv$/i.test(file.name)) {
        all = [{ name: file.name, table: parseCsv(await file.text()) }];
      } else {
        toast.error(t('wrongType'));
        return;
      }
      all = all.filter((s) => s.table.length > 1);
      if (all.length === 0) {
        toast.error(t('emptyFile'));
        return;
      }
      pickSheet(all, 0);
    } catch (err) {
      console.error('[broadcast-lists] reading the file failed:', err);
      toast.error(t('unreadable'));
    } finally {
      setReading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function save() {
    if (!canImport || !user || !accountId) return;
    setSaving(true);
    try {
      const outcome = await importIntoLists(createClient(), {
        accountId,
        userId: user.id,
        rows: result.rows,
        canCreateTags: canEditSettings,
      });
      const total = result.rows.length;
      toast.success(
        outcome.lists.length === 1
          ? t('done', { count: total, list: outcome.lists[0].name })
          : t('doneMany', { count: total, lists: outcome.lists.length }),
      );
      if (outcome.detailsFailed) toast.warning(t('detailsFailed'));
      if (outcome.skippedTags.length > 0) {
        toast.info(t('tagsSkipped', { tags: outcome.skippedTags.slice(0, 5).join(', ') }));
      }
      onImported(outcome);
      close();
    } catch (err) {
      toast.error(t('failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setSaving(false);
    }
  }

  const countryPicker = (
    <select
      value={country.country}
      aria-label={t('countryCode')}
      onChange={(e) => {
        const next = DIAL_CODES.find((c) => c.country === e.target.value);
        if (!next) return;
        setCountry(next);
        localStorage.setItem(DIAL_CODE_KEY, next.country);
      }}
      className={selectClass}
    >
      {DIAL_CODES.map((c) => (
        <option key={c.country} value={c.country}>
          +{c.code} {countryName(c.country)}
        </option>
      ))}
    </select>
  );

  const listInput = (
    <>
      <Input
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        maxLength={100}
        list="broadcast-list-names"
        dir="auto"
        aria-label={t('listName')}
        placeholder={t('listPlaceholder')}
      />
      <datalist id="broadcast-list-names">
        {listNames.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
    </>
  );

  const columnPicker = (
    value: number,
    label: string,
    onChange: (index: number) => void,
  ) => (
    <select
      value={value}
      aria-label={label}
      onChange={(e) => onChange(Number(e.target.value))}
      className={cn(selectClass, value >= 0 && 'border-primary bg-primary-soft')}
    >
      <option value={-1}>{t('noColumn')}</option>
      {headers.map((header, index) => (
        <option key={index} value={index}>
          {header || t('columnNumber', { number: index + 1 })}
        </option>
      ))}
    </select>
  );

  const step = paste ? 'paste' : map ? 'columns' : 'file';

  return (
    <>
      <DialogHeader className="border-border shrink-0 border-b px-5 py-4 pr-12">
        <DialogTitle>
          {step === 'columns' ? t('columnsTitle') : paste ? t('pasteTitle') : t('title')}
        </DialogTitle>
        <DialogDescription>
          {step === 'columns'
            ? t('columnsHint')
            : paste
              ? t('pasteHint')
              : t('fileHint')}
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {step === 'file' && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              void readFile(e.dataTransfer.files[0]);
            }}
            className={cn(
              'flex flex-col items-center rounded-xl border border-dashed px-4 py-10 text-center transition-colors',
              dragging ? 'border-primary bg-primary-soft' : 'border-border bg-muted/30',
            )}
          >
            <FileSpreadsheet className="text-primary size-10" aria-hidden />
            <p className="text-foreground mt-4 font-medium">{t('drop')}</p>
            <p className="text-muted-foreground mt-1 text-sm">{t('formats')}</p>
            <Button
              className="mt-5"
              onClick={() => fileRef.current?.click()}
              disabled={reading}
            >
              {reading && <Loader2 className="size-4 animate-spin" />}
              {t('chooseFile')}
            </Button>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button
                variant="outline"
                nativeButton={false}
                render={<a href={SAMPLE_FILE} download />}
              >
                <Download className="size-4" />
                {t('sample')}
              </Button>
              <Button variant="outline" onClick={() => setPaste(true)}>
                <ClipboardPaste className="size-4" />
                {t('pasteInstead')}
              </Button>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv"
              className="hidden"
              onChange={(e) => void readFile(e.target.files?.[0])}
            />
          </div>
        )}

        {step === 'paste' && (
          <div className="space-y-4">
            <Field label={t('listName')} required>
              {listInput}
            </Field>
            <Field label={t('numbers')} required>
              <Textarea
                value={pasted}
                onChange={(e) => setPasted(e.target.value)}
                rows={8}
                dir="ltr"
                aria-label={t('numbers')}
                placeholder={'+974 5550 0101\n55500102, Maryam'}
              />
            </Field>
            <Field label={t('countryCode')} hint={t('countryHint')}>
              {countryPicker}
            </Field>
          </div>
        )}

        {step === 'columns' && map && (
          <div className="divide-border divide-y">
            {sheets.length > 1 && (
              <Row label={t('sheet')}>
                <select
                  value={sheetIndex}
                  aria-label={t('sheet')}
                  onChange={(e) => pickSheet(sheets, Number(e.target.value))}
                  className={selectClass}
                >
                  {sheets.map((s, index) => (
                    <option key={index} value={index}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Row>
            )}
            <Row label={t('fields.phone')} required hint={t('countryHint')}>
              {columnPicker(map.phone, t('fields.phone'), (phone) => setMap({ ...map, phone }))}
              {countryPicker}
            </Row>
            <Row
              label={t('fields.list')}
              required
              hint={map.list >= 0 ? t('listColumnHint') : undefined}
            >
              {columnPicker(map.list, t('fields.list'), (list) => setMap({ ...map, list }))}
              {(map.list < 0 || withoutList || target !== listName) && listInput}
            </Row>
            {(['name', 'email', 'company', 'tags'] as const).map((key) => (
              <Row
                key={key}
                label={t(`fields.${key}`)}
                hint={key === 'tags' ? t('tagsHint') : undefined}
              >
                {columnPicker(map[key], t(`fields.${key}`), (index) =>
                  setMap({ ...map, [key]: index }),
                )}
              </Row>
            ))}
            {customFields.map((field) => (
              <Row key={field.id} label={field.field_name}>
                {columnPicker(map.custom[field.id] ?? -1, field.field_name, (index) =>
                  setMap({ ...map, custom: { ...map.custom, [field.id]: index } }),
                )}
              </Row>
            ))}
          </div>
        )}
      </div>

      {step !== 'file' && (
        <div className="border-border flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-5 py-3">
          <p className="text-muted-foreground min-w-0 flex-1 text-xs" aria-live="polite">
            {result && (
              <>
                {t('ready', { count: result.rows.length })}
                {result.duplicates > 0 && ` ${t('duplicates', { count: result.duplicates })}`}
                {result.invalid > 0 && ` ${t('invalid', { count: result.invalid })}`}
                {longName && ` ${t('longName')}`}
              </>
            )}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => {
                if (startWithPaste) return close();
                setPaste(false);
                setMap(null);
              }}
            >
              {startWithPaste ? t('cancel') : t('back')}
            </Button>
            <Button onClick={() => void save()} disabled={!canImport || saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {saving ? t('importing') : t('importButton')}
            </Button>
          </div>
        </div>
      )}
    </>
  );
}

function Label({ label, required }: { label: string; required?: boolean }) {
  return (
    <span dir="auto" className="text-foreground text-sm font-medium">
      {label}
      {required && <span className="text-destructive"> *</span>}
    </span>
  );
}

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label label={label} required={required} />
      {children}
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

function Row({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-2 py-3 first:pt-0 sm:grid-cols-2 sm:gap-4">
      <div className="sm:pt-2">
        <Label label={label} required={required} />
        {hint && <p className="text-muted-foreground mt-1 text-xs">{hint}</p>}
      </div>
      <div className="space-y-2">{children}</div>
    </div>
  );
}
