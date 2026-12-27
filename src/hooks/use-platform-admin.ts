'use client';

import { useEffect, useState } from 'react';

/** Whether this person runs the install (platform_admins). Null until known. */
export function usePlatformAdmin(userId: string | undefined): boolean | null {
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    fetch('/api/platform/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled) setIsAdmin(data?.is_platform_admin === true);
      })
      .catch(() => {
        if (!cancelled) setIsAdmin(false);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);
  return isAdmin;
}
