// Automatic logout. The last use is kept per browser, so any open tab
// counts and a closed laptop is noticed when it is opened again. It is
// kept with the session it belongs to: an old one can't end a new login.

export const IDLE_LIMIT_MS = 12 * 60 * 60_000;
const KEY = 'last-used';

export function markUsed(sessionId: string, now = Date.now()): void {
  try {
    localStorage.setItem(KEY, `${sessionId} ${now}`);
  } catch {
    // Storage is blocked: no automatic logout in this browser.
  }
}

export function isIdle(sessionId: string, now = Date.now()): boolean {
  try {
    const [session, last] = localStorage.getItem(KEY)?.split(' ') ?? [];
    return session === sessionId && now - Number(last) > IDLE_LIMIT_MS;
  } catch {
    return false;
  }
}
