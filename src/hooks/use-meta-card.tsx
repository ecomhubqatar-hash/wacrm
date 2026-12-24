"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { MetaCardStatus } from "@/app/api/whatsapp/meta-card/route";
import { useAuth } from "@/hooks/use-auth";

interface MetaCardContextValue {
  /** Null while loading, when it failed, or for people who can't add a card. */
  status: MetaCardStatus | null;
  refresh: () => Promise<MetaCardStatus | null>;
  /** Meta's page with the "Add payment method" button. */
  href: string;
  /** Call when `href` is opened: checks again once they come back. */
  onOpen: () => void;
}

const WHATSAPP_MANAGER = "https://business.facebook.com/wa/manage/home/";

const MetaCardContext = createContext<MetaCardContextValue>({
  status: null,
  refresh: async () => null,
  href: WHATSAPP_MANAGER,
  onOpen: () => {},
});

/** Whether the workspace has added a card for Meta's message fees. */
export function MetaCardProvider({ children }: { children: ReactNode }) {
  const { accountId, canEditSettings } = useAuth();
  const [status, setStatus] = useState<MetaCardStatus | null>(null);
  const opened = useRef(false);

  const refresh = useCallback((): Promise<MetaCardStatus | null> => {
    if (!accountId || !canEditSettings) return Promise.resolve(null);
    return fetch("/api/whatsapp/meta-card", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<MetaCardStatus>) : null))
      .then((data) => {
        if (data) setStatus(data);
        return data;
      })
      .catch(() => null);
  }, [accountId, canEditSettings]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && opened.current) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  const value = useMemo<MetaCardContextValue>(
    () => ({
      status,
      refresh,
      href: status?.waba_id
        ? `${WHATSAPP_MANAGER}?waba_id=${encodeURIComponent(status.waba_id)}`
        : WHATSAPP_MANAGER,
      onOpen: () => {
        opened.current = true;
      },
    }),
    [status, refresh],
  );
  return <MetaCardContext.Provider value={value}>{children}</MetaCardContext.Provider>;
}

export function useMetaCard(): MetaCardContextValue {
  return useContext(MetaCardContext);
}
