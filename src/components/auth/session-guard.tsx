'use client';

import { useEffect } from 'react';

import { isIdle, markUsed } from '@/lib/auth/idle';
import { sessionIdOf } from '@/lib/auth/login-pass';
import { createClient } from '@/lib/supabase/client';

const CHECK_EVERY_MS = 60_000;
const USES = ['pointerdown', 'keydown', 'scroll'] as const;

/** Notes the login with the server and logs out a browser nobody uses. */
export function SessionGuard() {
  useEffect(() => {
    const supabase = createClient();
    const stop = new AbortController();

    void supabase.auth.getSession().then(({ data }) => {
      const sessionId = sessionIdOf(data.session?.access_token);
      if (!sessionId || stop.signal.aborted) return;
      let leaving = false;
      let marked = 0;

      const leaveIfIdle = () => {
        if (!leaving && isIdle(sessionId)) {
          leaving = true;
          void supabase.auth.signOut({ scope: 'local' }).finally(() => {
            window.location.href = '/login?reason=idle';
          });
        }
        return leaving;
      };
      const onUse = () => {
        // Checked first: the first touch after a night away doesn't count.
        if (leaveIfIdle()) return;
        const now = Date.now();
        if (now - marked < CHECK_EVERY_MS / 2) return;
        marked = now;
        markUsed(sessionId, now);
      };

      onUse();
      if (leaving) return;
      void fetch('/api/login/seen', { method: 'POST' }).catch(() => {});
      const timer = setInterval(leaveIfIdle, CHECK_EVERY_MS);
      stop.signal.addEventListener('abort', () => clearInterval(timer));
      for (const use of USES) {
        window.addEventListener(use, onUse, { passive: true, capture: true, signal: stop.signal });
      }
    });

    return () => stop.abort();
  }, []);

  return null;
}
