import { useEffect } from "react";

/**
 * In-memory copy of what each screen last showed, so going back to a page
 * paints straight away while it refetches in the background.
 *
 * Every page loads its own data from the browser, and each round trip to
 * the database costs a few hundred milliseconds for users far from it.
 * Without this, every page switch starts from a spinner.
 *
 * Rules for callers:
 *   - It is a first paint, never a source of truth: always refetch.
 *   - Only remember loaded data. Pass `undefined` while loading or after an
 *     error, so an empty placeholder can't come back as "nothing here".
 *
 * Kept in memory only (customer data must not reach localStorage) and tied
 * to one signed-in user, see `claimViewCache`.
 */
const MAX_ENTRIES = 150;

const views = new Map<string, unknown>();
let owner: string | null = null;

/** Empties the cache unless it already belongs to `userId`. */
export function claimViewCache(userId: string | null): void {
  if (owner === userId) return;
  views.clear();
  owner = userId;
}

export function recallView<T>(key: string): T | undefined {
  return views.get(key) as T | undefined;
}

export function rememberView(key: string, value: unknown): void {
  // Without an owner (signed out) there is nobody the data belongs to.
  if (owner === null) return;
  // Re-insert so the least recently written entry is the one evicted.
  views.delete(key);
  views.set(key, value);
  if (views.size > MAX_ENTRIES) {
    const oldest = views.keys().next().value;
    if (oldest !== undefined) views.delete(oldest);
  }
}

/**
 * Fills `key` ahead of the first visit. Skipped when a screen has already
 * remembered something, and dropped if the user changed while it loaded.
 * A failure is ignored: the screen simply loads for itself.
 */
export async function preloadView(
  key: string,
  load: () => Promise<unknown>,
): Promise<void> {
  const loadingFor = owner;
  if (loadingFor === null || views.has(key)) return;
  try {
    const value = await load();
    if (value === undefined || owner !== loadingFor || views.has(key)) return;
    rememberView(key, value);
  } catch {
    // Best effort.
  }
}

/** Remembers `value` under `key` whenever it changes; skips `undefined`. */
export function useRememberView(key: string, value: unknown): void {
  useEffect(() => {
    if (value !== undefined) rememberView(key, value);
  }, [key, value]);
}
