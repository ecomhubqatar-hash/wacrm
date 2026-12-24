// Outgoing email through the mailbox in SMTP_USER / SMTP_PASS. Server-only.

import nodemailer from 'nodemailer';
import { getT } from '@/lib/i18n/translate';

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

export async function sendMail(
  config: SmtpConfig,
  mail: { to: string; subject: string; text: string; html: string },
): Promise<void> {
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
    .sendMail({ from: { name: getT('AuthShell')('brand'), address: config.from }, ...mail });
}
