// Writes each login in the activity log and emails the person when it
// comes from a browser they haven't used before (migration 074).
// Server-only.

import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { after } from 'next/server';

import { requireFinishedLogin } from '@/lib/auth/login-codes';
import { sendMail, smtpConfig } from '@/lib/email/smtp';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';

const DEVICE_COOKIE = 'device';
const DEVICE_SECONDS = 400 * 24 * 60 * 60; // the longest browsers allow

/** "Chrome on Windows". Only for people to recognise their own device. */
export function describeDevice(userAgent: string): string {
  const find = (names: [RegExp, string][]) => names.find(([re]) => re.test(userAgent))?.[1];
  const browser = find([
    [/Edg/, 'Edge'],
    [/OPR|Opera/, 'Opera'],
    [/SamsungBrowser/, 'Samsung Internet'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ]);
  const system = find([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Mac OS X/, 'Mac'],
    [/Linux/, 'Linux'],
  ]);
  return [browser, system].filter(Boolean).join(' · ') || '?';
}

/** The country Vercel or Cloudflare names. Null on a server without them. */
function countryOf(headers: Headers): string | null {
  const code = headers.get('x-vercel-ip-country') ?? headers.get('cf-ipcountry');
  if (!code || !/^[A-Z]{2}$/.test(code)) return null;
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Safe to call more than once per login. Never makes a login fail. */
export async function noteLogin(request: Request): Promise<void> {
  try {
    const { userId, sessionId, email } = await requireFinishedLogin();
    const jar = await cookies();
    const known = jar.get(DEVICE_COOKIE)?.value;
    const device = known && /^[0-9a-f]{64}$/.test(known) ? known : randomBytes(32).toString('hex');
    const name = describeDevice(request.headers.get('user-agent') ?? '');
    const place = countryOf(request.headers);

    const { data, error } = await supabaseAdmin().rpc('note_login', {
      p_user: userId,
      p_session: sessionId,
      p_device_hash: createHash('sha256').update(device).digest('hex'),
      p_detail: { device: name, place },
    });
    if (error) {
      // PGRST202: migration 074 hasn't been run.
      if (error.code !== 'PGRST202') console.error('[login] note_login failed:', error.message);
      return;
    }
    if (data === 'noted') return;

    jar.set(DEVICE_COOKIE, device, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: DEVICE_SECONDS,
    });
    if (data === 'new') {
      after(() => emailNewDevice(email, [name, place].filter(Boolean).join(', ')));
    }
  } catch (err) {
    console.error('[login] could not note a login:', err instanceof Error ? err.message : err);
  }
}

async function emailNewDevice(to: string, device: string): Promise<void> {
  const config = smtpConfig();
  if (!config) return;
  const t = getT('NewDevice.email');
  const lines = [t('intro'), device, t('wasYou'), t('notYou')];
  try {
    await sendMail(config, {
      to,
      subject: t('subject'),
      text: lines.join('\n\n'),
      // `device` is built from fixed names above, never from raw headers.
      html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f2937;line-height:1.6">
<p>${lines[0]}</p><p style="font-size:18px;font-weight:bold">${lines[1]}</p>
<p>${lines[2]}</p><p>${lines[3]}</p></div>`,
    });
  } catch (err) {
    console.error('[login] new device email failed:', err instanceof Error ? err.message : err);
  }
}
