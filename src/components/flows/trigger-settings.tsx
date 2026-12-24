'use client';

/**
 * What starts a bot: the list of triggers in the order the builder shows
 * them, and the settings of the one that is picked. Shared by the
 * canvas's left column (BotPalette) and the list view's trigger panel.
 */

import { useEffect, useState } from 'react';
import {
  CalendarDays,
  CircleCheck,
  Copy,
  Hand,
  HelpCircle,
  Mail,
  Megaphone,
  MessageCircle,
  MessageSquareText,
  PenLine,
  RotateCcw,
  Sparkles,
  Target,
  UserPlus,
  UserRoundCheck,
  Webhook,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { FlowTriggerType } from '@/lib/flows/types';
import { newWebhookToken } from '@/lib/flows/webhook-token';
import { createClient } from '@/lib/supabase/client';
import { DialCodePicker } from './dial-code-picker';
import { useFlowEditor, type BuilderState } from './flow-editor-state';
import { useApprovedTemplates, useCustomFields } from './forms/account-data';

type T = ReturnType<typeof useTranslations>;
type TriggerConfig = Record<string, unknown>;

export const TRIGGER_GROUPS: { id: string; types: FlowTriggerType[] }[] = [
  {
    id: 'messages',
    types: [
      'keyword',
      'any_message',
      'no_keyword_match',
      'first_inbound_message',
      'first_daily_message',
      'message_from_ad',
    ],
  },
  {
    id: 'chats',
    types: [
      'conversation_opened',
      'conversation_closed',
      'conversation_reopened',
      'agent_assigned',
    ],
  },
  { id: 'customers', types: ['new_contact', 'lead_from_ad', 'contact_field_changed'] },
  { id: 'templates', types: ['template_delivered'] },
  { id: 'connections', types: ['webhook', 'manual'] },
];

export const TRIGGER_ICONS: Record<FlowTriggerType, LucideIcon> = {
  keyword: MessageSquareText,
  any_message: MessageCircle,
  no_keyword_match: HelpCircle,
  first_inbound_message: Sparkles,
  first_daily_message: CalendarDays,
  message_from_ad: Megaphone,
  conversation_opened: Mail,
  conversation_closed: CircleCheck,
  conversation_reopened: RotateCcw,
  agent_assigned: UserRoundCheck,
  new_contact: UserPlus,
  lead_from_ad: Target,
  contact_field_changed: PenLine,
  template_delivered: MessageSquareText,
  webhook: Webhook,
  manual: Hand,
};

/** Switches the start type, keeping only the number filter. */
export function withTriggerType(s: BuilderState, type: FlowTriggerType): BuilderState {
  const config: TriggerConfig = Array.isArray(s.trigger_config.channel_ids)
    ? { channel_ids: s.trigger_config.channel_ids }
    : {};
  if (type === 'keyword') config.keywords = [];
  if (type === 'webhook') config.webhook_token = newWebhookToken();
  return { ...s, trigger_type: type, trigger_config: config };
}

/** One sentence on when a trigger starts the bot. */
export function triggerHelp(t: T, type: FlowTriggerType): string {
  return t(`triggerHelp.${type}`, { variable: '{{vars.new_value}}' });
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Help text and settings of the bot's current trigger. */
export function TriggerSettings() {
  const t = useTranslations('Flows.builder');
  const { state, setState } = useFlowEditor();
  const type = state.trigger_type;
  const config = state.trigger_config;

  /** Undefined removes a key, so a cleared setting leaves nothing behind. */
  const patch = (next: TriggerConfig) =>
    setState((s) => {
      const merged = { ...s.trigger_config, ...next };
      for (const key of Object.keys(merged)) {
        if (merged[key] === undefined) delete merged[key];
      }
      return { ...s, trigger_config: merged };
    });

  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-xs leading-relaxed">{triggerHelp(t, type)}</p>
      {type === 'keyword' && (
        <div>
          <FieldLabel>{t('keywordsLabel')}</FieldLabel>
          <KeywordsInput
            keywords={Array.isArray(config.keywords) ? (config.keywords as string[]) : []}
            onChange={(keywords) => patch({ keywords })}
            t={t}
          />
        </div>
      )}
      {type === 'contact_field_changed' && (
        <ChangedFieldPicker
          value={str(config.field)}
          onChange={(field) => patch({ field })}
          t={t}
        />
      )}
      {type === 'template_delivered' && (
        <DeliveredTemplatePicker
          value={str(config.template_name)}
          onChange={(template_name) => patch({ template_name })}
          t={t}
        />
      )}
      {type === 'webhook' && <WebhookSettings config={config} onChange={patch} t={t} />}
      {type !== 'manual' && (
        <ChannelFilter
          value={Array.isArray(config.channel_ids) ? (config.channel_ids as string[]) : []}
          onChange={(ids) => patch({ channel_ids: ids.length ? ids : undefined })}
          t={t}
        />
      )}
    </div>
  );
}

function FieldLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-muted-foreground mb-1 block text-xs">{children}</span>;
}

const ANY = '__any__';

/** A picker whose first choice is "any of them" (no setting saved). */
function AnyOrOnePicker({
  label,
  anyLabel,
  value,
  options,
  onChange,
}: {
  label: string;
  anyLabel: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string | undefined) => void;
}) {
  // A saved choice that has since been deleted still shows as itself.
  const known = !value || options.some((o) => o.value === value);
  const all = known ? options : [...options, { value, label: value }];
  return (
    <div>
      <FieldLabel>{label}</FieldLabel>
      <Select
        value={value || ANY}
        onValueChange={(v) => onChange(v === ANY ? undefined : String(v))}
      >
        <SelectTrigger className="bg-muted w-full" aria-label={label}>
          <SelectValue>{all.find((o) => o.value === value)?.label ?? anyLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ANY}>{anyLabel}</SelectItem>
          {all.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

interface PickerProps {
  value: string;
  onChange: (value: string | undefined) => void;
  t: T;
}

function ChangedFieldPicker({ value, onChange, t }: PickerProps) {
  const custom = useCustomFields();
  return (
    <AnyOrOnePicker
      label={t('triggerSettings.whichField')}
      anyLabel={t('triggerSettings.anyField')}
      value={value}
      onChange={onChange}
      options={[
        ...['name', 'email', 'company'].map((f) => ({ value: f, label: t(`studio.field_${f}`) })),
        ...custom.map((f) => ({ value: `custom:${f.id}`, label: f.field_name })),
      ]}
    />
  );
}

function DeliveredTemplatePicker({ value, onChange, t }: PickerProps) {
  const templates = useApprovedTemplates() ?? [];
  // One template can exist in several languages; the trigger covers all.
  const names = [...new Set(templates.map((tpl) => tpl.name))];
  return (
    <AnyOrOnePicker
      label={t('triggerSettings.whichTemplate')}
      anyLabel={t('triggerSettings.anyTemplate')}
      value={value}
      onChange={onChange}
      options={names.map((name) => ({ value: name, label: name }))}
    />
  );
}

function WebhookSettings({
  config,
  onChange,
  t,
}: {
  config: TriggerConfig;
  onChange: (patch: TriggerConfig) => void;
  t: T;
}) {
  const token = str(config.webhook_token);
  const origin = typeof window === 'undefined' ? '' : window.location.origin;
  const address = token ? `${origin}/api/flows/hook/${token}` : '';
  const phonePath = str(config.phone_path);
  const namePath = str(config.name_path);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      toast.success(t('triggerSettings.copied'));
    } catch {
      toast.error(t('triggerSettings.copyFailed'));
    }
  }

  return (
    <>
      <div>
        <FieldLabel>{t('triggerSettings.address')}</FieldLabel>
        <div className="flex gap-2">
          <Input
            readOnly
            value={address}
            onFocus={(e) => e.target.select()}
            aria-label={t('triggerSettings.address')}
            className="bg-muted min-w-0 font-mono text-xs"
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={copy}
            disabled={!address}
            aria-label={t('triggerSettings.copy')}
            title={t('triggerSettings.copy')}
          >
            <Copy className="size-4" />
          </Button>
        </div>
        <p className="text-muted-foreground mt-1 text-[11px] leading-relaxed">
          {t('triggerSettings.addressHelp')}
        </p>
      </div>
      <pre className="border-border bg-muted/40 text-foreground overflow-x-auto rounded-md border p-2 font-mono text-[11px] leading-relaxed">
        {`{\n  "phone": "+974 5550 0101",\n  "name": "Sara",\n  "order": "1001"\n}`}
      </pre>
      <p className="text-muted-foreground -mt-1.5 text-[11px] leading-relaxed">
        {t.raw('triggerSettings.sampleHelp')}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <label>
          <FieldLabel>{t('triggerSettings.phonePath')}</FieldLabel>
          <Input
            value={phonePath}
            onChange={(e) => onChange({ phone_path: e.target.value || undefined })}
            placeholder="phone"
            className="bg-muted font-mono text-xs"
          />
        </label>
        <label>
          <FieldLabel>{t('triggerSettings.namePath')}</FieldLabel>
          <Input
            value={namePath}
            onChange={(e) => onChange({ name_path: e.target.value || undefined })}
            placeholder="name"
            className="bg-muted font-mono text-xs"
          />
        </label>
      </div>
      <DialCodePicker
        label={t('triggerSettings.dialCode')}
        value={str(config.dial_code)}
        onChange={(dial_code) => onChange({ dial_code })}
      />
    </>
  );
}

// ============================================================
// Keyword trigger input
// ============================================================

/**
 * Comma-separated keyword entry. Keeps a local draft string so the
 * comma (and trailing space) the user types survive until they're done
 * — parsing into the keywords array on every keystroke stripped the
 * trailing comma the instant it was typed, making it impossible to
 * start a second keyword (issue #234). We commit on blur / Enter, then
 * re-display the cleaned, rejoined form. Seeded once on mount; the
 * component unmounts/remounts when the trigger type changes, so the
 * seed stays in sync. Mirrors the automations builder's KeywordMatchConfig.
 */
function KeywordsInput({
  keywords,
  onChange,
  t,
}: {
  keywords: string[];
  onChange: (keywords: string[]) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const [draft, setDraft] = useState(keywords.join(', '));

  function commit() {
    const parsed = draft
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);
    setDraft(parsed.join(', '));
    onChange(parsed);
  }

  return (
    <Input
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        }
      }}
      placeholder={t('keywordsPlaceholder')}
      className="bg-muted"
    />
  );
}

// ============================================================
// "Only on these numbers" — shown when the account has 2+ numbers
// ============================================================

function ChannelFilter({
  value,
  onChange,
  t,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  t: ReturnType<typeof useTranslations>;
}) {
  const [numbers, setNumbers] = useState<
    Array<{ id: string; label: string | null; phone_number_id: string; is_default: boolean }>
  >([]);
  useEffect(() => {
    let cancelled = false;
    createClient()
      .from('whatsapp_config')
      .select('id, label, phone_number_id, is_default')
      .order('created_at')
      .then(({ data }) => {
        if (!cancelled && data) setNumbers(data as typeof numbers);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  if (numbers.length < 2) return null;
  const all = value.length === 0;
  return (
    <div>
      <label className="text-muted-foreground mb-1 block text-xs">
        {t('channelFilterLabel')}
      </label>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
        <label className="flex items-center gap-1.5">
          <input
            type="checkbox"
            checked={all}
            onChange={() => onChange([])}
            className="h-3.5 w-3.5 accent-[var(--primary)]"
          />
          {t('channelFilterAll')}
        </label>
        {numbers.map((n) => (
          <label key={n.id} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={value.includes(n.id)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...value, n.id]
                    : value.filter((id) => id !== n.id),
                )
              }
              className="h-3.5 w-3.5 accent-[var(--primary)]"
            />
            {n.label || n.phone_number_id}
            {n.is_default && (
              <span className="text-muted-foreground">({t('channelDefault')})</span>
            )}
          </label>
        ))}
      </div>
    </div>
  );
}
