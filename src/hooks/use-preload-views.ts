"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { preloadViews } from "@/lib/preload-views";

/** Leaves the screen being opened a head start. */
const START_DELAY_MS = 800;

/**
 * Screens the menu leads to. Some links only exist while their submenu is
 * open, too late for Next to have fetched the page behind them.
 */
const MENU_ROUTES = [
  "/dashboard",
  "/inbox",
  "/contacts",
  "/broadcasts",
  "/flows",
  "/automations",
  "/agents",
  "/pipelines",
  "/settings",
  "/notifications",
];

/** Fills the other screens' first view once per sign-in. */
export function usePreloadViews(): void {
  const { user, accountId } = useAuth();
  const userId = user?.id;
  const router = useRouter();

  useEffect(() => {
    if (!userId || !accountId) return;
    // Respect a browser asked to save data.
    const connection = (navigator as { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      for (const route of MENU_ROUTES) router.prefetch(route);
      void preloadViews({
        db: createClient(),
        accountId,
        cancelled: () => cancelled,
      });
    }, START_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [userId, accountId, router]);
}
