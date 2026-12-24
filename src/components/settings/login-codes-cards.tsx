'use client';

import { useCallback, useEffect, useState } from 'react';
import { Copy, KeyRound, Loader2, Mail, Smartphone, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

import type { LoginSecurity } from '@/app/api/login/security/route';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createClient } from '@/lib/supabase/client';
import { recallView, useRememberView } from '@/lib/view-cache';

class RequestError extends Error {
  constructor(
    message: string,
    readonly reason?: string,
  ) {
    super(message);
  }
}

async function call(method: string, url: string, body?: object) {
  const res = await fetch(url, {
    method,
    ...(body && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new RequestError(data.error ?? '', data.reason);
  return data;
}

/** Two-factor, backup codes and (for the owner) emailed login codes. */
export function LoginCodesCards() {
  const t = useTranslations('LoginCodes.settings');
  const [info, setInfo] = useState<LoginSecurity | null>(
    () => recallView<LoginSecurity>('settings:login-security') ?? null,
  );
  const [failed, setFailed] = useState(false);
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  useRememberView('settings:login-security', info);

  const refresh = useCallback(async () => {
    try {
      setInfo(await call('GET', '/api/login/security'));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set after the fetch
    void refresh();
  }, [refresh]);

  const makeCodes = useCallback(async () => {
    try {
      setNewCodes((await call('POST', '/api/login/backup-codes')).codes);
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t('failed'));
    }
    await refresh();
  }, [refresh, t]);

  /** After a new login step is switched on: never leave them without codes. */
  const afterTurnedOn = useCallback(async () => {
    if (info?.backup_codes_left) await refresh();
    else await makeCodes();
  }, [info?.backup_codes_left, refresh, makeCodes]);

  if (!info) {
    return failed ? (
      <p className="text-sm text-muted-foreground">{t('unavailable')}</p>
    ) : (
      <Loader2 className="mx-auto my-6 size-5 animate-spin text-muted-foreground" />
    );
  }

  return (
    <>
      <TwoFactorCard on={info.two_factor_on} onTurnedOn={afterTurnedOn} onChanged={refresh} />
      <BackupCodesCard left={info.backup_codes_left} onMake={makeCodes} />
      {info.admin && (
        <EmailCodesCard
          on={info.email_codes_on}
          admin={info.admin}
          onTurnedOn={afterTurnedOn}
          onChanged={refresh}
        />
      )}
      <NewCodesDialog codes={newCodes} onClose={() => setNewCodes(null)} />
    </>
  );
}

function StatusBadge({ on }: { on: boolean }) {
  const t = useTranslations('LoginCodes.settings');
  return <Badge variant={on ? 'default' : 'secondary'}>{t(on ? 'on' : 'off')}</Badge>;
}

function CodeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useTranslations('LoginCodes.settings');
  return (
    <div className="space-y-2">
      <Label htmlFor="setup-code">{t('codeLabel')}</Label>
      <Input
        id="setup-code"
        autoFocus
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="000000"
        className="max-w-40 tracking-[0.2em]"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      />
    </div>
  );
}

function TwoFactorCard({
  on,
  onTurnedOn,
  onChanged,
}: {
  on: boolean;
  onTurnedOn: () => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations('LoginCodes.settings');
  const supabase = createClient();
  const [setup, setSetup] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start() {
    setBusy(true);
    try {
      // A setup that was started and never finished blocks a new one.
      const { data: existing } = await supabase.auth.mfa.listFactors();
      for (const factor of existing?.all ?? []) {
        if (factor.status !== 'verified') {
          await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        issuer: t('issuer'),
      });
      if (error) throw error;
      setCode('');
      setError(null);
      setSetup({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t('failed'));
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!setup) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.id, code });
    setBusy(false);
    if (error) {
      setCode('');
      setError(error.code === 'mfa_verification_failed' ? t('wrongAppCode') : error.message);
      return;
    }
    setSetup(null);
    toast.success(t('twoFactorOn'));
    await onTurnedOn();
  }

  async function remove() {
    setBusy(true);
    try {
      await call('DELETE', '/api/login/two-factor');
      await supabase.auth.refreshSession();
      setRemoving(false);
      toast.success(t('twoFactorOff'));
      await onChanged();
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t('failed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Smartphone className="size-4 text-primary" />
          {t('twoFactorTitle')}
          <StatusBadge on={on} />
        </CardTitle>
        <CardDescription>{t('twoFactorDesc')}</CardDescription>
      </CardHeader>
      <CardContent>
        {on ? (
          <Button variant="outline" onClick={() => setRemoving(true)}>
            {t('turnOff')}
          </Button>
        ) : (
          <Button onClick={() => void start()} disabled={busy}>
            {busy && !setup && <Loader2 className="size-4 animate-spin" />}
            {t('setUp')}
          </Button>
        )}
      </CardContent>

      <Dialog open={setup !== null} onOpenChange={(open) => !open && setSetup(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('setUpTitle')}</DialogTitle>
            <DialogDescription>{t('setUpScan')}</DialogDescription>
          </DialogHeader>
          {setup && (
            <form
              id="two-factor-setup"
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                void confirm();
              }}
            >
              {/* White in both themes: scanners need the contrast. */}
              {/* eslint-disable-next-line @next/next/no-img-element -- inline SVG from Supabase */}
              <img
                src={setup.qr}
                alt={t('qrAlt')}
                className="mx-auto size-44 rounded-lg bg-white p-2"
              />
              <p className="text-center text-xs text-muted-foreground">
                {t('setUpManual')}
                <code className="mt-1 block break-all text-foreground select-all">
                  {setup.secret}
                </code>
              </p>
              <CodeInput value={code} onChange={setCode} />
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </form>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSetup(null)} disabled={busy}>
              {t('cancel')}
            </Button>
            <Button type="submit" form="two-factor-setup" disabled={busy || code.length !== 6}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t('turnOn')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={removing} onOpenChange={setRemoving}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('removeTitle')}</DialogTitle>
            <DialogDescription>{t('removeDesc')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(false)} disabled={busy}>
              {t('cancel')}
            </Button>
            <Button variant="destructive" onClick={() => void remove()} disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t('turnOff')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function BackupCodesCard({ left, onMake }: { left: number; onMake: () => Promise<void> }) {
  const t = useTranslations('LoginCodes.settings');
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <KeyRound className="size-4 text-primary" />
          {t('backupTitle')}
        </CardTitle>
        <CardDescription>{t('backupDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await onMake();
            setBusy(false);
          }}
        >
          {busy && <Loader2 className="size-4 animate-spin" />}
          {t(left ? 'backupReplace' : 'backupMake')}
        </Button>
        <span className="text-sm text-muted-foreground">{t('backupLeft', { count: left })}</span>
      </CardContent>
    </Card>
  );
}

function NewCodesDialog({ codes, onClose }: { codes: string[] | null; onClose: () => void }) {
  const t = useTranslations('LoginCodes.settings');
  async function copy() {
    try {
      await navigator.clipboard.writeText((codes ?? []).join('\n'));
      toast.success(t('copied'));
    } catch {
      toast.error(t('copyFailed'));
    }
  }
  return (
    <Dialog open={codes !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('newCodesTitle')}</DialogTitle>
          <DialogDescription>{t('newCodesDesc')}</DialogDescription>
        </DialogHeader>
        <ul className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted p-4 text-center font-mono text-sm text-foreground select-all">
          {codes?.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={() => void copy()}>
            <Copy className="size-4" />
            {t('copy')}
          </Button>
          <Button onClick={onClose}>{t('savedThem')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EmailCodesCard({
  on,
  admin,
  onTurnedOn,
  onChanged,
}: {
  on: boolean;
  admin: NonNullable<LoginSecurity['admin']>;
  onTurnedOn: () => Promise<void>;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslations('LoginCodes.settings');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Runs one action; false when it failed (and the reason is on screen). */
  async function act(action: () => Promise<unknown>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await action();
      return true;
    } catch (err) {
      const message = (err instanceof Error && err.message) || t('failed');
      const reason = err instanceof RequestError && err.reason;
      setError(reason ? `${message} (${reason})` : message);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const settings = (body: object) => act(() => call('POST', '/api/login/settings', body));

  async function turnOn() {
    if (await settings({ action: 'on', code })) {
      setSentTo(null);
      setCode('');
      toast.success(t('emailCodesOn'));
      await onTurnedOn();
    }
  }

  async function forPerson(action: 'add-skip' | 'reset-two-factor', done: string) {
    if (await settings({ action, email })) {
      setEmail('');
      toast.success(done);
      await onChanged();
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <Mail className="size-4 text-primary" />
          {t('emailCodesTitle')}
          <StatusBadge on={on} />
        </CardTitle>
        <CardDescription>{t('emailCodesDesc')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {on ? (
          <Button
            variant="outline"
            disabled={busy}
            onClick={async () => {
              if (await settings({ action: 'off' })) await onChanged();
            }}
          >
            {t('turnOff')}
          </Button>
        ) : !admin.email_ready ? (
          <p className="rounded-lg border border-border bg-muted px-3 py-2 text-sm text-muted-foreground">
            {t('emailNotReady')}
          </p>
        ) : sentTo ? (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void turnOn();
            }}
          >
            <p className="text-sm text-muted-foreground">{t('testSent', { email: sentTo })}</p>
            <CodeInput value={code} onChange={setCode} />
            <div className="flex gap-2">
              <Button type="submit" disabled={busy || code.length !== 6}>
                {t('turnOnForEveryone')}
              </Button>
              <Button type="button" variant="ghost" onClick={() => setSentTo(null)} disabled={busy}>
                {t('cancel')}
              </Button>
            </div>
          </form>
        ) : (
          <Button
            disabled={busy}
            onClick={() =>
              void act(async () => {
                setSentTo((await call('POST', '/api/login/send', {})).sent_to);
              })
            }
          >
            {busy && <Loader2 className="size-4 animate-spin" />}
            {t('sendTest')}
          </Button>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

        <div className="space-y-3 border-t border-border pt-4">
          <div>
            <p className="text-sm font-medium text-foreground">{t('skipsTitle')}</p>
            <p className="text-sm text-muted-foreground">{t('skipsDesc')}</p>
          </div>
          {admin.skips.length > 0 && (
            <ul className="space-y-1">
              {admin.skips.map((skip) => (
                <li
                  key={skip.user_id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-muted px-3 py-1.5 text-sm text-foreground"
                >
                  <span className="truncate">{skip.email}</span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('removeSkip', { email: skip.email })}
                    disabled={busy}
                    onClick={async () => {
                      if (await settings({ action: 'remove-skip', user_id: skip.user_id }))
                        await onChanged();
                    }}
                  >
                    <X className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-2">
            <Label htmlFor="login-help-email">{t('personEmail')}</Label>
            <Input
              id="login-help-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !email.trim()}
                onClick={() => void forPerson('add-skip', t('skipAdded'))}
              >
                {t('addSkip')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !email.trim()}
                onClick={() => void forPerson('reset-two-factor', t('twoFactorOff'))}
              >
                {t('resetTwoFactor')}
              </Button>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
