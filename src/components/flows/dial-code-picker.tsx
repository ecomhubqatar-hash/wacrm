'use client';

import { useLocale } from 'next-intl';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DIAL_CODES } from '@/lib/broadcast-lists/import-sheet';

/** Country code for phone numbers written without one. */
export function DialCodePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (code: string) => void;
}) {
  const current = value || DIAL_CODES[0].code;
  const countries = new Intl.DisplayNames([useLocale()], { type: 'region' });
  const name = (country: string, code: string) => `${countries.of(country) ?? country} +${code}`;
  const picked = DIAL_CODES.find((c) => c.code === current);
  return (
    <div>
      <span className="text-muted-foreground mb-1 block text-xs">{label}</span>
      <Select value={current} onValueChange={(v) => onChange(String(v))}>
        <SelectTrigger className="bg-muted w-full" aria-label={label}>
          <SelectValue>{picked ? name(picked.country, picked.code) : `+${current}`}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          {DIAL_CODES.map((c) => (
            <SelectItem key={c.country} value={c.code}>
              {name(c.country, c.code)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
