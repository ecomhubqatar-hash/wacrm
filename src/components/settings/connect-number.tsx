'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Loader2, Phone, Smartphone } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Connects a WhatsApp number through Meta's Embedded Signup popup.
 *
 * mode "api": a number used only through the API. The business picks or
 * adds it in the popup and chooses a 6-digit PIN here, which registers it.
 *
 * mode "business_app": a number already on the WhatsApp Business app
 * (coexistence). The business scans a code in their phone app, keeps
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
  mode: 'api' | 'business_app';
  /** Called with the new number's phone_number_id once it is saved. */
  onConnected: (phoneNumberId: string) => void | Promise<void>;
}

export function ConnectNumber({ mode, onConnected }: Props) {
  const apiOnly = mode === 'api';
  const t = useTranslations(
    apiOnly ? 'Settings.whatsapp.apiNumber' : 'Settings.whatsapp.coexistence',
  );
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [cfg, setCfg] = useState<{ appId: string; configId: string } | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  // The popup reports the WABA/phone ids and the code separately; keep
  // whichever arrives first until the other one does.
  const sessionRef = useRef<{ wabaId?: string; phoneNumberId?: string; code?: string }>({});
  const finishingRef = useRef(false);
  // Both modes can be on screen, and the popup's messages reach the whole
  // window: only the one that opened it may act on them.
  const openedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/whatsapp/embedded-signup')
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { appId: string; configId: string };
        if (cancelled) return;
        setCfg(body);
        // Ready before the click: browsers block a popup that opens too
        // long after one. If this fails, the click tries again.
        loadFacebookSdk(body.appId).catch(() => {});
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const stop = useCallback(() => {
    sessionRef.current = {};
    openedRef.current = false;
    setBusy(false);
  }, []);

  const finish = useCallback(async () => {
    const { wabaId, phoneNumberId, code } = sessionRef.current;
    // For a phone app number Meta may report only the WABA; the server
    // then looks the number up.
    if (!wabaId || !code || finishingRef.current) return;
    finishingRef.current = true;
    try {
      const res = await fetch('/api/whatsapp/embedded-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          waba_id: wabaId,
          phone_number_id: phoneNumberId,
          mode,
          ...(apiOnly ? { pin } : {}),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        phone_number_id?: string;
        sync_requested?: { contacts: boolean; history: boolean };
        registered?: boolean;
        registration_error?: string | null;
      };
      if (!res.ok) {
        toast.error(body.error || t('failed'));
        return;
      }
      if (apiOnly && body.registered === false) {
        // Saved, but Meta refused the PIN. The page shows how to retry.
        toast.error(body.registration_error || t('failed'), { duration: 12000 });
      } else {
        toast.success(
          !apiOnly && body.sync_requested?.history ? t('connectedWithHistory') : t('connected'),
        );
      }
      setPin('');
      await onConnected(body.phone_number_id ?? phoneNumberId ?? '');
    } catch {
      toast.error(t('failed'));
    } finally {
      finishingRef.current = false;
      stop();
    }
  }, [apiOnly, mode, onConnected, pin, stop, t]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!openedRef.current || !isFacebookOrigin(event.origin)) return;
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
      if (data.event === 'FINISH_ONLY_WABA') {
        // They finished without choosing a phone number.
        stop();
        toast.error(t('noNumber'));
      } else if (data.event?.startsWith('FINISH')) {
        sessionRef.current.wabaId = data.data?.waba_id;
        sessionRef.current.phoneNumberId = data.data?.phone_number_id;
        void finish();
      } else if (data.event === 'CANCEL' || data.event === 'ERROR') {
        // Meta reports its own errors as CANCEL with a message.
        stop();
        if (data.event === 'ERROR' || data.data?.error_message) {
          toast.error(data.data?.error_message || t('failed'));
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [finish, stop, t]);

  const start = async () => {
    if (!cfg) return;
    setBusy(true);
    sessionRef.current = {};
    openedRef.current = true;
    try {
      const fb = await loadFacebookSdk(cfg.appId);
      fb.login(
        (response) => {
          // Stopped here while Meta's window was still open.
          if (!openedRef.current) return;
          const code = response?.authResponse?.code;
          if (code) {
            sessionRef.current.code = code;
            void finish();
            // The details normally arrive first. The code only lives for
            // 30 seconds, so don't wait on them for long.
            window.setTimeout(() => {
              if (sessionRef.current.code !== code || finishingRef.current) return;
              stop();
              toast.error(t('failed'));
            }, 15_000);
          } else {
            // Closed or cancelled before Finish.
            stop();
          }
        },
        {
          config_id: cfg.configId,
          response_type: 'code',
          override_default_response_type: true,
          extras: {
            setup: {},
            ...(apiOnly ? {} : { featureType: 'whatsapp_business_app_onboarding' }),
            sessionInfoVersion: '3',
          },
        },
      );
    } catch {
      stop();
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
          {(apiOnly
            ? (['pointNewNumber', 'pointCode', 'pointCard'] as const)
            : (['pointKeepApp', 'pointHistory', 'pointPhone'] as const)
          ).map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
        {apiOnly && (
          <div className="space-y-2">
            <Label htmlFor="api-number-pin">{t('pin')}</Label>
            <Input
              id="api-number-pin"
              inputMode="numeric"
              autoComplete="off"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              disabled={busy}
              aria-describedby="api-number-pin-hint"
              className="w-32 tracking-widest"
            />
            <p id="api-number-pin-hint" className="text-xs text-muted-foreground">
              {t('pinHint')}
            </p>
          </div>
        )}
        <Button onClick={start} disabled={busy || !cfg || (apiOnly && pin.length !== 6)}>
          {busy ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : apiOnly ? (
            <Phone className="size-4" aria-hidden="true" />
          ) : (
            <Smartphone className="size-4" aria-hidden="true" />
          )}
          {busy ? t('connecting') : t('button')}
        </Button>
        {busy && (
          // A blocked popup reports nothing back, so always leave a way out.
          <p role="status" className="text-sm text-muted-foreground">
            {t('waiting')}{' '}
            <button
              type="button"
              onClick={stop}
              className="font-medium text-foreground underline underline-offset-2"
            >
              {t('stop')}
            </button>
          </p>
        )}
      </CardContent>
    </Card>
  );
}
