// The middleware's memory of a finished login (migration 069), so it does
// not ask the database again on every request. The database enforces the
// login steps on its own; this cookie only decides whether the middleware
// has to ask. It is signed because routes that use the service role rely
// on the middleware's answer. Web Crypto only: this runs in the middleware.

export const LOGIN_PASS_COOKIE = 'login-pass';
export const LOGIN_PASS_SECONDS = 10 * 60;

/** `session_id` of a Supabase access token. Does not check the signature. */
export function sessionIdOf(accessToken: string | undefined): string | null {
  const payload = accessToken?.split('.')[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')));
    return typeof claims.session_id === 'string' ? claims.session_id : null;
  } catch {
    return null;
  }
}

function key(): Promise<CryptoKey> | null {
  const secret = process.env.ENCRYPTION_KEY;
  if (!secret) return null;
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(`login-pass:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

const body = (sessionId: string, expires: string) =>
  new TextEncoder().encode(`${sessionId}.${expires}`);

/** Null when there is no secret to sign with; the check then always runs. */
export async function createLoginPass(
  sessionId: string,
  now = Date.now(),
): Promise<string | null> {
  const k = await key();
  if (!k) return null;
  const expires = String(now + LOGIN_PASS_SECONDS * 1000);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, body(sessionId, expires)));
  return `${expires}.${Array.from(mac, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export async function isLoginPass(
  value: string | undefined,
  sessionId: string,
  now = Date.now(),
): Promise<boolean> {
  const [, expires, hex] = value?.match(/^(\d{1,15})\.([0-9a-f]{64})$/) ?? [];
  if (!expires || Number(expires) <= now) return false;
  const k = await key();
  if (!k) return false;
  const mac = Uint8Array.from(hex.match(/../g)!, (h) => parseInt(h, 16));
  return crypto.subtle.verify('HMAC', k, mac, body(sessionId, expires));
}
