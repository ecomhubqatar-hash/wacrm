'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Bot, Sparkles, Settings2, BarChart3 } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { AiPlayground } from '@/components/agents/ai-playground';
import { AiUsageCard } from '@/components/agents/ai-usage';
import { AiConfig } from '@/components/settings/ai-config';
import { AiGate } from '@/components/billing/ai-gate';
import { AiStatus } from '@/components/billing/ai-status';
import { AiCreditsLine } from '@/components/billing/ai-credits-line';
import { useAuth } from '@/hooks/use-auth';
import { useBilling } from '@/hooks/use-billing';
import { recallView, rememberView } from '@/lib/view-cache';
import { canEditSettings } from '@/lib/auth/roles';

type Tab = 'playground' | 'setup' | 'usage';

export default function AgentsPage() {
  const t = useTranslations('Agents');
  const { accountRole } = useAuth();
  const { info } = useBilling();
  const credits = info?.agent_credits ?? null;
  // Clients on the shared AI key see credits; tokens are the platform owner's.
  const canViewUsage = !credits && !!accountRole && canEditSettings(accountRole);
  const [tab, setTab] = useState<Tab>(() =>
    recallView<boolean>('agents:configured') === false ? 'setup' : 'playground',
  );
  const [saves, setSaves] = useState(0);
  const [decided, setDecided] = useState(
    () => recallView('agents:configured') !== undefined,
  );

  // Once the user picks a tab, the check below must not move them off it.
  const pickedRef = useRef(false);
  const pick = (next: Tab) => {
    pickedRef.current = true;
    setTab(next);
  };

  // Land first-time users on Setup, returning users on the Playground.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/ai/config');
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        rememberView('agents:configured', Boolean(data?.configured));
        if (!pickedRef.current) setTab(data?.configured ? 'playground' : 'setup');
      } catch {
        if (!cancelled && !pickedRef.current) setTab('setup');
      } finally {
        if (!cancelled) setDecided(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div>
      <div className="flex items-center gap-2">
        <Bot className="h-6 w-6 text-primary" />
        <h1 className="text-2xl font-bold tracking-tight text-foreground">
          {t('title')}
        </h1>
      </div>
      <p className="mt-1 text-sm text-muted-foreground">
        {t('description')}
      </p>

      <AiGate balance="agent">
        <AiStatus current="agent" refreshKey={String(saves)} />

        {credits && (
          <div className="mt-6 max-w-lg rounded-lg border border-border bg-card p-4">
            <AiCreditsLine balance="agent" credits={credits} />
            <Link
              href="/agents/guide"
              className="mt-2 inline-block text-xs font-medium text-primary underline-offset-2 hover:underline"
            >
              {t('guideLink')}
            </Link>
          </div>
        )}
        {decided && (
          <Tabs
            value={tab}
            onValueChange={(v) => pick(v as Tab)}
            className="mt-6"
          >
            <TabsList>
              <TabsTrigger value="playground">
                <Sparkles className="mr-1.5 h-4 w-4" /> {t('tabPlayground')}
              </TabsTrigger>
              <TabsTrigger value="setup">
                <Settings2 className="mr-1.5 h-4 w-4" /> {t('tabSetup')}
              </TabsTrigger>
              {canViewUsage && (
                <TabsTrigger value="usage">
                  <BarChart3 className="mr-1.5 h-4 w-4" /> {t('tabUsage')}
                </TabsTrigger>
              )}
            </TabsList>

            <TabsContent value="playground" className="mt-4">
              <AiPlayground onGoToSetup={() => pick('setup')} />
            </TabsContent>

            <TabsContent value="setup" className="mt-4">
              <AiConfig onSaved={() => setSaves((n) => n + 1)} />
            </TabsContent>

            {canViewUsage && (
              <TabsContent value="usage" className="mt-4">
                <AiUsageCard />
              </TabsContent>
            )}
          </Tabs>
        )}
      </AiGate>
    </div>
  );
}
