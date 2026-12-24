/**
 * Starts a GET when the pointer reaches a link, so the response is on its
 * way (or here) by the time the next screen asks for it. Each response is
 * used once and only while fresh: editors must open on current data.
 */
const FRESH_MS = 10_000;

const warmed = new Map<string, { at: number; response: Promise<Response> }>();

export function warmFetch(url: string): void {
  const existing = warmed.get(url);
  if (existing && Date.now() - existing.at < FRESH_MS) return;
  const response = fetch(url);
  // Handled by whoever takes it; if nobody does, it must not surface.
  response.catch(() => {});
  warmed.set(url, { at: Date.now(), response });
}

/** The warmed response if there is a fresh one, otherwise a new request. */
export async function takeFetch(url: string): Promise<Response> {
  const entry = warmed.get(url);
  warmed.delete(url);
  if (entry && Date.now() - entry.at < FRESH_MS) {
    try {
      return await entry.response;
    } catch {
      // The early request failed; ask again.
    }
  }
  return fetch(url);
}
