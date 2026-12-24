// The second login step on the server: who is asking, the codes, and the
// email that carries them. Server-only. Rules and limits: migration 069.

import { createHmac, randomInt } from 'node:crypto';
import nodemailer from 'nodemailer';
import type { SupabaseClient } from '@supabase/supabase-js';

import { ForbiddenError, UnauthorizedError } from '@/lib/auth/account';
import { sessionIdOf } from '@/lib/auth/login-pass';
import { supabaseAdmin } from '@/lib/flows/admin-client';
import { getT } from '@/lib/i18n/translate';
import { createClient } from '@/lib/supabase/server';

export interface LoginSession {
  supabase: SupabaseClient;
  userId: string;
  email: string;
  sessionId: string;
}

/** The signed-in session, whether or not its login is finished. */
export async function currentLogin(): Promise<LoginSession> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  // getUser() has just checked this same token with Supabase.
  const sessionId = sessionIdOf(session?.access_token);
  if (!user?.email || !sessionId) throw new UnauthorizedError();
  return { supabase, userId: user.id, email: user.email, sessionId };
}

/** The signed-in session, only once every login step is done. */
export async function requireFinishedLogin(): Promise<LoginSession> {
  const login = await currentLogin();
  const { data, error } = await login.supabase.rpc('login_is_complete');
  if (error || data !== true) throw new ForbiddenError();
  return login;
}

/** Whether this user may change the login rules for everyone. */
export async function isLoginAdmin(userId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin().rpc('is_login_admin', { p_user: userId });
  return !error && data === true;
}

const BACKUP_CODE_COUNT = 10;
const BACKUP_CODE_LENGTH = 10;
// No 0/O or 1/I/L: people copy these from paper.
const BACKUP_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function hashCode(owner: string, code: string): string {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret) throw new Error('ENCRYPTION_KEY is not set');
  return createHmac('sha256', `login-codes:${secret}`).update(`${owner}:${code}`).digest('hex');
}

export function newEmailCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function newBackupCodes(): string[] {
  return Array.from({ length: BACKUP_CODE_COUNT }, () =>
    Array.from(
      { length: BACKUP_CODE_LENGTH },
      () => BACKUP_ALPHABET[randomInt(BACKUP_ALPHABET.length)],
    ).join(''),
  );
}

/** "abcde-fghjk " → "ABCDEFGHJK" */
export function normalizeBackupCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/** "sara@example.com" → "s•••@example.com" */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  return `${email.slice(0, 1)}•••${email.slice(at)}`;
}

export interface SmtpConfig {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
}

/** Null until SMTP_USER and SMTP_PASS are set. Gmail unless told otherwise. */
export function smtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  const user = env.SMTP_USER?.trim();
  const host = env.SMTP_HOST?.trim() || 'smtp.gmail.com';
  // Google shows app passwords in groups of four; the spaces aren't part of it.
  const pass =
    host === 'smtp.gmail.com' ? env.SMTP_PASS?.replace(/\s/g, '') : env.SMTP_PASS;
  if (!user || !pass) return null;
  return {
    host,
    port: Number(env.SMTP_PORT) || 465,
    user,
    pass,
    from: env.SMTP_FROM?.trim() || user,
  };
}

async function emailCode(config: SmtpConfig, to: string, code: string): Promise<void> {
  const t = getT('LoginCodes.email');
  const text = [t('intro', { code }), t('expires'), t('notYou')];
  await nodemailer
    .createTransport({
      host: config.host,
      port: config.port,
      secure: config.port === 465,
      requireTLS: config.port !== 465,
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    })
    .sendMail({
      from: { name: getT('AuthShell')('brand'), address: config.from },
      to,
      subject: t('subject', { code }),
      text: text.join('\n\n'),
      html: `<div style="font-family:Arial,sans-serif;font-size:15px;color:#1f2937;line-height:1.6">
<p>${t('yourCode')}</p>
<p style="font-size:30px;font-weight:bold;letter-spacing:6px;margin:16px 0">${code}</p>
<p>${text[1]}</p><p style="color:#6b7280">${text[2]}</p></div>`,
    });
}

export type SendResult =
  | { status: 'sent' }
  | { status: 'wait'; seconds: number }
  | { status: 'limit' }
  | { status: 'failed'; reason: string };

/** Emails this session a new code, unless one is already on its way. */
export async function sendLoginCode(login: LoginSession, again: boolean): Promise<SendResult> {
  const config = smtpConfig();
  if (!config) return { status: 'failed', reason: 'SMTP_USER / SMTP_PASS are not set' };

  const admin = supabaseAdmin();
  const code = newEmailCode();
  const { data, error } = await admin.rpc('begin_login_code', {
    p_user: login.userId,
    p_session: login.sessionId,
    p_hash: hashCode(login.sessionId, code),
    p_again: again,
  });
  if (error) throw new Error(`begin_login_code: ${error.message}`);
  if (data.status !== 'send') return data as SendResult;

  try {
    await emailCode(config, login.email, code);
    return { status: 'sent' };
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    console.error('[login codes] email failed:', reason);
    // Nothing arrived, so it must not count towards the limits.
    await admin.from('login_codes').delete().eq('id', data.id);
    return { status: 'failed', reason };
  }
}

export type CheckResult = 'ok' | 'wrong' | 'expired';

export async function checkLoginCode(login: LoginSession, code: string): Promise<CheckResult> {
  const { data, error } = await supabaseAdmin().rpc('check_login_code', {
    p_user: login.userId,
    p_session: login.sessionId,
    p_hash: hashCode(login.sessionId, code),
  });
  if (error) throw new Error(`check_login_code: ${error.message}`);
  return data as CheckResult;
}
