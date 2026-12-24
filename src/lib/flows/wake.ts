/**
 * Browser side: tell the server something changed that may start a bot
 * (a chat was closed or assigned, a customer was added or edited), so
 * the bot starts now and not at the next timer tick. Fire and forget.
 */
export function wakeBots(): void {
  void fetch('/api/flows/wake', { method: 'POST', keepalive: true }).catch(() => {});
}
