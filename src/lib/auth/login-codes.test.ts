import { describe, expect, it } from 'vitest';
import {
  hashCode,
  maskEmail,
  newBackupCodes,
  newEmailCode,
  normalizeBackupCode,
  smtpConfig,
} from './login-codes';

const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv;

describe('codes', () => {
  it('makes 6-digit email codes and 10 different backup codes', () => {
    expect(newEmailCode()).toMatch(/^\d{6}$/);
    const codes = newBackupCodes();
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(normalizeBackupCode(code)).toBe(code);
  });

  it('ties a hash to its owner', () => {
    expect(hashCode('a', '123456')).toBe(hashCode('a', '123456'));
    expect(hashCode('a', '123456')).not.toBe(hashCode('b', '123456'));
  });

  it('accepts a backup code however it was typed', () => {
    expect(normalizeBackupCode(' abcde-23456 ')).toBe('ABCDE23456');
  });

  it('masks the email', () => {
    expect(maskEmail('sara@example.com')).toBe('s•••@example.com');
  });
});

describe('smtpConfig', () => {
  it('is null until a user and password are set', () => {
    expect(smtpConfig(env({}))).toBeNull();
    expect(smtpConfig(env({ SMTP_USER: 'a@example.com' }))).toBeNull();
  });

  it('defaults to Gmail and drops the spaces in an app password', () => {
    expect(smtpConfig(env({ SMTP_USER: 'a@example.com', SMTP_PASS: 'abcd efgh' }))).toEqual({
      host: 'smtp.gmail.com',
      port: 465,
      user: 'a@example.com',
      pass: 'abcdefgh',
      from: 'a@example.com',
    });
  });

  it('leaves another provider\'s password alone', () => {
    const config = smtpConfig(
      env({ SMTP_HOST: 'smtp.example.com', SMTP_PORT: '587', SMTP_USER: 'u', SMTP_PASS: 'a b' }),
    );
    expect(config).toMatchObject({ host: 'smtp.example.com', port: 587, pass: 'a b' });
  });
});
