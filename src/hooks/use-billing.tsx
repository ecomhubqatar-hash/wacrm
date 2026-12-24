"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { BillingInfo } from "@/app/api/billing/route";
import { useAuth } from "@/hooks/use-auth";

interface BillingContextValue {
  /** Null while loading, when it failed, or when billing isn't set up. */
  info: BillingInfo | null;
  loading: boolean;
  refresh: () => Promise<void>;
}

const BillingContext = createContext<BillingContextValue>({
  info: null,
  loading: false,
  refresh: async () => {},
});

/** The signed-in workspace's plan, shared by every dashboard page. */
export function BillingProvider({ children }: { children: ReactNode }) {
  const { accountId } = useAuth();
  const [info, setInfo] = useState<BillingInfo | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    if (!accountId) return;
    try {
      const res = await fetch("/api/billing", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as BillingInfo;
      setInfo(data.enabled ? data : null);
    } catch {
      // Keep what we had. The server enforces the lock either way.
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A tab left open for days should notice a payment, or a missed one.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const value = useMemo(() => ({ info, loading, refresh }), [info, loading, refresh]);
  return <BillingContext.Provider value={value}>{children}</BillingContext.Provider>;
}

export function useBilling(): BillingContextValue {
  return useContext(BillingContext);
}
