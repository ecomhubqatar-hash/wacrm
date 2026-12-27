import type { Metadata } from 'next';
import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

import { AuthCard, authLink } from '@/components/auth/auth-card';
import { ConnectClaude } from '@/components/auth/connect-claude';
import { requireRole } from '@/lib/auth/account';
import {
  callbackUrl,
  isLocalCallback,
  parseConnectRequest,
} from '@/lib/mcp/oauth';
import { requirePlatformAdmin } from '@/lib/platform/admin';

export const metadata: Metadata = {
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
};

/**
 * Where Claude sends someone who adds the CRM as a connector. The
 * middleware has them log in first and brings them back.
 */
export default async function ConnectClaudePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations('ConnectClaude');
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === 'string') params.set(key, value);
  }

  const asked = parseConnectRequest((name) => params.get(name));
  if (!asked)
    return (
      <Refused
        title={t('badLinkTitle')}
        body={t('badLinkBody')}
        back={t('back')}
      />
    );

  let account;
  try {
    await requirePlatformAdmin();
    ({ account } = await requireRole('admin'));
  } catch {
    return (
      <Refused
        title={t('refusedTitle')}
        body={t('refusedBody')}
        back={t('back')}
      />
    );
  }

  const local = isLocalCallback(asked.redirectUri);
  return (
    <AuthCard
      title={t('title')}
      description={t(local ? 'descriptionLocal' : 'description', {
        workspace: account.name,
        host: new URL(asked.redirectUri).host,
      })}
    >
      <ConnectClaude
        query={params.toString()}
        cancelUrl={callbackUrl(asked, { error: 'access_denied' })}
      />
    </AuthCard>
  );
}

function Refused({
  title,
  body,
  back,
}: {
  title: string;
  body: string;
  back: string;
}) {
  return (
    <AuthCard title={title} description={body}>
      <Link href="/dashboard" className={authLink}>
        {back}
      </Link>
    </AuthCard>
  );
}
