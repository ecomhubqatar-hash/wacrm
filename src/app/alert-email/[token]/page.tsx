import type { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'

import { AlertEmailChoice } from '@/components/ai-rules/alert-email-choice'
import { supabaseAdmin } from '@/lib/ai/admin-client'
import type { AlertContact } from '@/lib/ai-rules/types'

// The link is what proves the address is theirs, so it must not leak.
export const metadata: Metadata = {
  referrer: 'no-referrer',
  robots: { index: false, follow: false },
}

/** Where someone outside the team agrees to a workspace's alerts, or stops them. */
export default async function AlertEmailPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const t = await getTranslations('AlertEmail')
  const { data } = await supabaseAdmin()
    .from('alert_contacts')
    .select('email, status, account:accounts(name)')
    .eq('token', token)
    .maybeSingle()
  const contact = data as unknown as
    | (Pick<AlertContact, 'email' | 'status'> & { account: { name: string } })
    | null

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-md rounded-lg border border-border bg-card p-6">
        {contact ? (
          <AlertEmailChoice
            token={token}
            email={contact.email}
            workspace={contact.account.name}
            initial={contact.status}
          />
        ) : (
          <>
            <h1 className="text-lg font-semibold text-foreground">{t('unknownTitle')}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{t('unknownBody')}</p>
          </>
        )}
      </div>
    </main>
  )
}
