'use client';

import { Suspense, useMemo, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ArrowLeft } from 'lucide-react';

import { useAuth } from '@/hooks/use-auth';
import { usePlatformAdmin } from '@/hooks/use-platform-admin';
import { useTheme } from '@/hooks/use-theme';
import { SettingsRail } from '@/components/settings/settings-rail';
import { SettingsOverview } from '@/components/settings/settings-overview';
import { ProfileForm } from '@/components/settings/profile-form';
import { SecurityPanel } from '@/components/settings/security-panel';
import { AppearancePanel } from '@/components/settings/appearance-panel';
import { WhatsAppConfig } from '@/components/settings/whatsapp-config';
import { SocialChannels } from '@/components/settings/social-channels';
import { ChannelsManager } from '@/components/settings/channels-manager';
import { TemplateManager } from '@/components/settings/template-manager';
import { QuickRepliesManager } from '@/components/settings/quick-replies-manager';
import { FieldsAndTagsPanel } from '@/components/settings/fields-and-tags-panel';
import { DealsSettings } from '@/components/settings/deals-settings';
import { InboxSettings } from '@/components/settings/inbox-settings';
import { ActivityLog } from '@/components/settings/activity-log';
import { MembersTab } from '@/components/settings/members-tab';
import { BillingPanel } from '@/components/settings/billing-panel';
import { ApiKeysSettings } from '@/components/settings/api-keys-settings';
import { ClaudeConnector } from '@/components/settings/claude-connector';
import {
  DEFAULT_SECTION,
  SECTION_META,
  resolveSection,
  type SettingsSection,
} from '@/components/settings/settings-sections';

// `useSearchParams` opts this page out of static prerendering unless it
// sits under a Suspense boundary. Without one, the production build hits
// the "missing Suspense with CSR bailout" error and the whole page bails
// to client-side rendering — shipping a settings screen whose rail never
// wires up its click handlers. You land on the section the URL carried
// (the account-menu Settings link points at `?tab=whatsapp`) and can't
// navigate away. Mirror the login/signup split: a thin wrapper supplies
// the boundary; the inner component reads the query string.
export default function SettingsPage() {
  return (
    <Suspense fallback={null}>
      <SettingsPageInner />
    </Suspense>
  );
}

function SettingsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { defaultCurrency, user } = useAuth();
  const isPlatformAdmin = usePlatformAdmin(user?.id);
  const { mode } = useTheme();
  const t = useTranslations('Settings');

  // The URL (`?tab=`) is the single source of truth for the active
  // section — deep-linkable, and it keeps the existing links in the
  // app sidebar/header working. Legacy tab values (tags, custom-fields)
  // resolve onto their new home; unknown/empty → the Overview landing.
  const asked = resolveSection(searchParams.get('tab'));
  const section =
    SECTION_META[asked].platformOnly && isPlatformAdmin === false ? DEFAULT_SECTION : asked;

  const go = (next: SettingsSection) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', next);
    router.replace(`/settings?${params.toString()}`, { scroll: false });
  };

  // Cheap, fetch-free rail hints. The Overview landing carries the
  // full live status/counts; the rail just surfaces the two that are
  // already in context.
  const hints: Partial<Record<SettingsSection, ReactNode>> = useMemo(
    () => ({
      appearance: mode.charAt(0).toUpperCase() + mode.slice(1),
      deals: defaultCurrency,
    }),
    [mode, defaultCurrency],
  );

  const panel: Record<SettingsSection, ReactNode> = {
    overview: <SettingsOverview onSelect={go} />,
    profile: <ProfileForm />,
    security: <SecurityPanel />,
    appearance: <AppearancePanel />,
    channels: <ChannelsManager onSelect={go} />,
    whatsapp: <WhatsAppConfig />,
    social: <SocialChannels />,
    templates: <TemplateManager />,
    'quick-replies': <QuickRepliesManager />,
    fields: <FieldsAndTagsPanel />,
    inbox: <InboxSettings />,
    deals: <DealsSettings />,
    members: <MembersTab />,
    billing: <BillingPanel />,
    claude: isPlatformAdmin ? <ClaudeConnector /> : null,
    api: <ApiKeysSettings />,
    activity: <ActivityLog />,
  };

  const parent = SECTION_META[section].parent;

  return (
    <div className="-m-4 flex min-h-[calc(100dvh-3.5rem)] flex-col sm:-m-6 lg:flex-row">
      <h1 className="sr-only">{t('pageTitle')}</h1>
      <SettingsRail active={section} onSelect={go} hints={hints} isPlatformAdmin={!!isPlatformAdmin} />
      <div className="min-w-0 flex-1 p-4 sm:p-6">
        {parent && (
          <button
            type="button"
            onClick={() => go(parent)}
            className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            {t(`sections.${parent}`)}
          </button>
        )}
        {panel[section]}
      </div>
    </div>
  );
}
