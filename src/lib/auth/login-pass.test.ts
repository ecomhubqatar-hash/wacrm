import { describe, expect, it } from 'vitest';
import { createLoginPass, isLoginPass, LOGIN_PASS_SECONDS, sessionIdOf } from './login-pass';

describe('login pass', () => {
  it('is accepted for the session it was made for, until it expires', async () => {
    const pass = (await createLoginPass('session-a', 1000))!;
    expect(await isLoginPass(pass, 'session-a', 2000)).toBe(true);
    expect(await isLoginPass(pass, 'session-b', 2000)).toBe(false);
    expect(await isLoginPass(pass, 'session-a', 1000 + LOGIN_PASS_SECONDS * 1000)).toBe(false);
  });

  it('rejects a changed or missing value', async () => {
    const pass = (await createLoginPass('session-a', 1000))!;
    const [expires, mac] = pass.split('.');
    expect(await isLoginPass(`${Number(expires) + 1}.${mac}`, 'session-a', 2000)).toBe(false);
    expect(await isLoginPass(undefined, 'session-a')).toBe(false);
    expect(await isLoginPass('garbage', 'session-a')).toBe(false);
  });
});

describe('sessionIdOf', () => {
  it('reads the claim, and gives null for anything unreadable', () => {
    const payload = Buffer.from('{"session_id":"abc"}').toString('base64url');
    expect(sessionIdOf(`h.${payload}.s`)).toBe('abc');
    expect(sessionIdOf('h.!!.s')).toBeNull();
    expect(sessionIdOf(undefined)).toBeNull();
  });
});
