/** Fits a token made by newWebhookToken(). */
export const WEBHOOK_TOKEN_RE = /^[a-f0-9]{48}$/;

/** The secret part of a bot's own address. 192 random bits. */
export function newWebhookToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** A copied bot must not answer on the original's address. */
export function triggerConfigForCopy(
  triggerType: string,
  config: Record<string, unknown>,
): Record<string, unknown> {
  return triggerType === "webhook" ? { ...config, webhook_token: newWebhookToken() } : config;
}
