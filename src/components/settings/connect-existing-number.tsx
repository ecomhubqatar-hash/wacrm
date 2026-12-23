'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Smartphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/**
 * "Connect existing WhatsApp Business number" (coexistence).
 *
 * Opens Meta's Embedded Signup popup with the WhatsApp Business app
 * onboarding flow. The business scans a code in their phone app, keeps
 * using it, and the CRM receives the same number, its contacts and up
 * to six months of chats.
 */

type FbLoginResponse = { authResponse?: { code?: string } | null };
type FbSdk = {
  init: (opts: Record<string, unknown>) => void;
  login: (cb: (r: FbLoginResponse) => void, opts: Record<string, unknown>) => void;
};
declare global {
  interface Window {
    FB?: FbSdk;
    fbAsyncInit?: () => void;
  }
}

const SDK_SRC = 'https://connect.facebook.net/en_US/sdk.js';
const GRAPH_VERSION = 'v23.0';

let sdkPromise: Promise<FbSdk> | null = null;

function loadFacebookSdk(appId: string): Promise<FbSdk> {
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<FbSdk>((resolve, reject) => {
    const init = () => {
      const fb = window.FB;
      if (!fb) return reject(new Error('Facebook SDK missing'));
      fb.init({ appId, autoLogAppEvents: true, xfbml: false, version: GRAPH_VERSION });
      resolve(fb);
    };
    if (window.FB) return init();
    window.fbAsyncInit = init;
    const script = document.createElement('script');
    script.src = SDK_SRC;
    script.async = true;
    script.defer = true;
    script.crossOrigin = 'anonymous';
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error('Could not load the Facebook SDK'));
    };
    document.body.appendChild(script);
  });
  return sdkPromise;
}

/** True only for messages that really come from Meta's popup. */
function isFacebookOrigin(origin: string): boolean {
  try {
    const host = new URL(origin).hostname;
    return host === 'facebook.com' || host.endsWith('.facebook.com');
  } catch {
    return false;
  }
}

interface Props {
  /** Called with the new number's phone_number_id once it is saved. */
  onConnected: (phoneNumberId: string) => void | Promise<void>;
}

export function ConnectExistingNumber({ onConnected }: Props) {
  const t = useTranslations('Settings.whatsapp.coexistence');
  const [busy, setBusy] = useState(false);
  const [cfg, setCfg] = useState<{ appId: string; configId: string } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  // The popup reports the WABA/phone ids and the code separately; keep
  // whichever arrives first until the other one does.
  const sessionRef = useRef<{ wabaId?: string; phoneNumberId?: string; code?: string }>({});
  const finishingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/whatsapp/embedded-signup')
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { appId: string; configId: string };
        if (!cancelled) setCfg(body);
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const finish = useCallback(async () => {
    const { wabaId, phoneNumberId, code } = sessionRef.current;
    if (!wabaId || !phoneNumberId || !code || finishingRef.current) return;
    finishingRef.current = true;
    try {
      const res = await fetch('/api/whatsapp/embedded-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, waba_id: wabaId, phone_number_id: phoneNumberId }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        sync_requested?: { contacts: boolean; history: boolean };
      };
      if (!res.ok) {
        toast.error(body.error || t('failed'));
        return;
      }
      toast.success(
        body.sync_requested?.history ? t('connectedWithHistory') : t('connected'),
      );
      await onConnected(phoneNumberId);
    } catch {
      toast.error(t('failed'));
    } finally {
      sessionRef.current = {};
      finishingRef.current = false;
      setBusy(false);
    }
  }, [onConnected, t]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isFacebookOrigin(event.origin)) return;
      let data: {
        type?: string;
        event?: string;
        data?: { waba_id?: string; phone_number_id?: string; current_step?: string; error_message?: string };
      };
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (data?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (data.event === 'FINISH' || data.event === 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING') {
        sessionRef.current.wabaId = data.data?.waba_id;
        sessionRef.current.phoneNumberId = data.data?.phone_number_id;
        void finish();
      } else if (data.event === 'CANCEL') {
        sessionRef.current = {};
        setBusy(false);
      } else if (data.event === 'ERROR') {
        sessionRef.current = {};
        setBusy(false);
        toast.error(data.data?.error_message || t('failed'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [finish, t]);

  const start = async () => {
    if (!cfg) return;
    setBusy(true);
    sessionRef.current = {};
    try {
      const fb = await loadFacebookSdk(cfg.appId);
      fb.login(
        (response) => {
          const code = response?.authResponse?.code;
          if (code) {
            sessionRef.current.code = code;
            void finish();
          } else {
            // Closed or cancelled before Finish.
            setBusy(false);
          }
        },
        {
          config_id: cfg.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: {
            setup: {},
            featureType: 'whatsapp_business_app_onboarding',
            sessionInfoVersion: '3',
          },
        },
      );
    } catch {
      setBusy(false);
      toast.error(t('sdkFailed'));
    }
  };

  if (unavailable) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-foreground">{t('title')}</CardTitle>
        <CardDescription className="text-muted-foreground">{t('description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
          <li>{t('pointKeepApp')}</li>
          <li>{t('pointHistory')}</li>
          <li>{t('pointPhone')}</li>
        </ul>
        <Button onClick={start} disabled={busy || !cfg}>
          {busy ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Smartphone className="size-4" aria-hidden="true" />
          )}
          {busy ? t('connecting') : t('button')}
        </Button>
      </CardContent>
    </Card>
  );
}
