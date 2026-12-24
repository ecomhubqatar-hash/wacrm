'use client';

/**
 * The bot builder's left column: what starts the bot (Triggers) and the
 * steps it can take (Actions). Clicking a trigger makes it the bot's
 * start; clicking an action drops that step on the canvas.
 */

import { useState } from 'react';
import {
  CalendarDays,
  Hand,
  HelpCircle,
  MessageSquareText,
  RotateCcw,
  Search,
  UserPlus,
} from 'lucide-react';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import type { FlowTriggerType } from '@/lib/flows/types';
import { ChannelFilter, KeywordsInput, withTriggerType } from './flow-builder';
import { useFlowEditor } from './flow-editor-state';
import {
  ADD_NODE_TYPES,
  NodeIconChip,
  groupNodeTypesByCategory,
  type NodeType,
} from './shared';

const TRIGGERS: { type: FlowTriggerType; titleKey: string; icon: typeof Hand }[] = [
  { type: 'keyword', titleKey: 'triggerKeywordTitle', icon: MessageSquareText },
  { type: 'first_inbound_message', titleKey: 'triggerFirstInboundTitle', icon: UserPlus },
  { type: 'first_daily_message', titleKey: 'triggerFirstDailyTitle', icon: CalendarDays },
  { type: 'conversation_reopened', titleKey: 'triggerReopenedTitle', icon: RotateCcw },
  { type: 'no_keyword_match', titleKey: 'triggerNoKeywordTitle', icon: HelpCircle },
  { type: 'manual', titleKey: 'triggerManualTitle', icon: Hand },
];

export function BotPalette({ onAdd }: { onAdd: (type: NodeType) => void }) {
  const t = useTranslations('Flows.builder');
  const { state, setState } = useFlowEditor();
  const [tab, setTab] = useState<'triggers' | 'actions'>('actions');
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const matches = (label: string) => !q || label.toLowerCase().includes(q);

  const triggers = TRIGGERS.filter((tr) => matches(t(tr.titleKey)));
  const groups = groupNodeTypesByCategory(
    ADD_NODE_TYPES.filter((type) => matches(t(`nodes.${type}.label`)))
  );
  const nothing = tab === 'triggers' ? triggers.length === 0 : groups.length === 0;

  return (
    <aside className="border-border bg-card hidden w-72 shrink-0 flex-col border-r lg:flex">
      <div className="border-border flex shrink-0 border-b" role="group" aria-label={t('paletteLabel')}>
        {(['triggers', 'actions'] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              'h-12 flex-1 border-b-2 text-sm font-medium transition-colors',
              tab === id
                ? 'border-primary text-foreground'
                : 'text-muted-foreground hover:text-foreground border-transparent'
            )}
          >
            {t(`palette.${id}`)}
          </button>
        ))}
      </div>
      <div className="relative shrink-0 p-3">
        <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-6 size-4 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('paletteSearch')}
          aria-label={t('paletteSearch')}
          className="border-input text-foreground placeholder:text-muted-foreground focus-visible:ring-ring h-10 w-full rounded-lg border bg-transparent pr-3 pl-9 text-sm outline-none focus-visible:ring-2"
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {nothing && (
          <p className="text-muted-foreground py-6 text-center text-sm">{t('paletteEmpty')}</p>
        )}

        {tab === 'triggers' && (
          <ul className="flex flex-col gap-2">
            {triggers.map(({ type, titleKey, icon: Icon }) => {
              const active = state.trigger_type === type;
              return (
                <li key={type}>
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) setState((s) => withTriggerType(s, type));
                    }}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors',
                      active
                        ? 'border-primary bg-primary-soft text-foreground font-medium'
                        : 'border-border text-foreground hover:bg-muted/60'
                    )}
                  >
                    <Icon
                      className={cn('size-4.5 shrink-0', active ? 'text-primary' : 'text-muted-foreground')}
                      aria-hidden
                    />
                    {t(titleKey)}
                  </button>
                  {active && (
                    <div className="px-1 pt-2 pb-1">
                      <p className="text-muted-foreground text-xs leading-relaxed">
                        {t(`triggerHelp.${type}`)}
                      </p>
                      {type === 'keyword' && (
                        <div className="mt-2">
                          <KeywordsInput
                            keywords={
                              Array.isArray(state.trigger_config.keywords)
                                ? (state.trigger_config.keywords as string[])
                                : []
                            }
                            onChange={(keywords) =>
                              setState((s) => ({
                                ...s,
                                trigger_config: { ...s.trigger_config, keywords },
                              }))
                            }
                            t={t}
                          />
                        </div>
                      )}
                      {type !== 'manual' && (
                        <ChannelFilter
                          value={
                            Array.isArray(state.trigger_config.channel_ids)
                              ? (state.trigger_config.channel_ids as string[])
                              : []
                          }
                          onChange={(ids) =>
                            setState((s) => {
                              const rest = { ...s.trigger_config };
                              delete rest.channel_ids;
                              return {
                                ...s,
                                trigger_config: ids.length ? { ...rest, channel_ids: ids } : rest,
                              };
                            })
                          }
                          t={t}
                        />
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {tab === 'actions' &&
          groups.map((group) => (
            <section key={group.id} className="mb-4">
              <h3 className="text-muted-foreground mb-2 text-xs font-semibold tracking-wide uppercase">
                {t(`categories.${group.id}`)}
              </h3>
              <ul className="flex flex-col gap-1.5">
                {group.types.map((type) => (
                  <li key={type}>
                    <button
                      type="button"
                      onClick={() => onAdd(type)}
                      title={t(`nodes.${type}.blurb`)}
                      className="border-border text-foreground hover:bg-muted/60 focus-visible:ring-ring flex w-full items-center gap-3 rounded-lg border px-2.5 py-2 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <NodeIconChip type={type} size={28} iconSize={16} className="rounded-md" />
                      {t(`nodes.${type}.label`)}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
      </div>
    </aside>
  );
}
