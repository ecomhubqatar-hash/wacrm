'use client';

/**
 * The bot builder's left column: what starts the bot (Triggers) and the
 * steps it can take (Actions), in sections that fold away. Clicking a
 * trigger makes it the bot's start; clicking an action drops that step
 * on the canvas. Searching looks in both and opens every section.
 */

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { cn } from '@/lib/utils';
import { useFlowEditor } from './flow-editor-state';
import {
  ADD_NODE_TYPES,
  NodeIconChip,
  groupNodeTypesByCategory,
  type NodeType,
} from './shared';
import {
  TRIGGER_GROUPS,
  TRIGGER_ICONS,
  TriggerSettings,
  triggerHelp,
  withTriggerType,
} from './trigger-settings';

type Tab = 'triggers' | 'actions';

export function BotPalette({ onAdd }: { onAdd: (type: NodeType) => void }) {
  const t = useTranslations('Flows.builder');
  const { state, setState } = useFlowEditor();
  const [tab, setTab] = useState<Tab>('actions');
  const [query, setQuery] = useState('');
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const q = query.trim().toLowerCase();
  const matches = (label: string) => !q || label.toLowerCase().includes(q);

  const triggers = TRIGGER_GROUPS.map((group) => ({
    ...group,
    types: group.types.filter((type) => matches(t(`triggers.${type}`))),
  })).filter((group) => group.types.length > 0);
  const actions = groupNodeTypesByCategory(
    ADD_NODE_TYPES.filter((type) => matches(t(`nodes.${type}.label`)))
  );
  const found = { triggers: triggers.length > 0, actions: actions.length > 0 };
  // While searching, show the side that has the match.
  const other: Tab = tab === 'triggers' ? 'actions' : 'triggers';
  const shown = q && !found[tab] && found[other] ? other : tab;

  // Open the Triggers side at the one this bot uses.
  const current = useRef<HTMLLIElement>(null);
  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest' });
  }, [shown]);

  const section = (id: string, title: string, children: React.ReactNode) => {
    const open = !!q || !folded.has(id);
    return (
      <section key={id} className="border-border border-b last:border-b-0">
        <h3>
          <button
            type="button"
            aria-expanded={open}
            onClick={() =>
              setFolded((prev) => {
                const next = new Set(prev);
                if (!next.delete(id)) next.add(id);
                return next;
              })
            }
            className="text-foreground focus-visible:ring-ring flex h-11 w-full items-center justify-between rounded-md px-1 text-sm font-medium outline-none focus-visible:ring-2"
          >
            {title}
            <ChevronDown
              className={cn(
                'text-muted-foreground size-4 transition-transform motion-reduce:transition-none',
                !open && '-rotate-90'
              )}
              aria-hidden
            />
          </button>
        </h3>
        {open && <ul className="flex flex-col gap-1.5 pb-3">{children}</ul>}
      </section>
    );
  };

  return (
    <aside className="border-border bg-card hidden w-72 shrink-0 flex-col border-r lg:flex">
      <div className="border-border flex shrink-0 border-b" role="group" aria-label={t('paletteLabel')}>
        {(['triggers', 'actions'] as const).map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={shown === id}
            onClick={() => setTab(id)}
            className={cn(
              'h-12 flex-1 border-b-2 text-sm font-medium transition-colors',
              shown === id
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
        {!found[shown] && (
          <p className="text-muted-foreground py-6 text-center text-sm">{t('paletteEmpty')}</p>
        )}

        {shown === 'triggers' &&
          triggers.map((group) =>
            section(
              `trigger-${group.id}`,
              t(`triggerGroups.${group.id}`),
              group.types.map((type) => {
                const active = state.trigger_type === type;
                const Icon = TRIGGER_ICONS[type];
                return (
                  <li key={type} ref={active ? current : undefined}>
                    <button
                      type="button"
                      aria-pressed={active}
                      title={triggerHelp(t, type)}
                      onClick={() => {
                        if (!active) setState((s) => withTriggerType(s, type));
                      }}
                      className={cn(
                        'focus-visible:ring-ring flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none',
                        active
                          ? 'border-primary bg-primary-soft text-foreground font-medium'
                          : 'border-border text-foreground hover:bg-muted/60'
                      )}
                    >
                      <Icon
                        className={cn(
                          'size-4.5 shrink-0',
                          active ? 'text-primary' : 'text-muted-foreground'
                        )}
                        aria-hidden
                      />
                      {t(`triggers.${type}`)}
                    </button>
                    {active && (
                      <div className="px-1 pt-2 pb-3">
                        <TriggerSettings />
                      </div>
                    )}
                  </li>
                );
              })
            )
          )}

        {shown === 'actions' &&
          actions.map((group) =>
            section(
              `action-${group.id}`,
              t(`categories.${group.id}`),
              group.types.map((type) => (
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
              ))
            )
          )}
      </div>
    </aside>
  );
}
