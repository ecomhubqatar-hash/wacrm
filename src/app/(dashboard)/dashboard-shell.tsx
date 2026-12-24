"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { BillingProvider, useBilling } from "@/hooks/use-billing";
import { WorkspaceGate } from "@/components/billing/workspace-gate";
import { usePreloadViews } from "@/hooks/use-preload-views";
import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { isOpen } from "@/lib/platform/plan";
import { AccountAccessAlert } from "@/components/layout/account-access-alert";
import { SessionGuard } from "@/components/auth/session-guard";
import { PresenceHeartbeat } from "@/components/presence/presence-heartbeat";
import { BrowserNotificationsListener } from "@/components/notifications/browser-notifications-listener";

// Auth-gated dashboard shell. Extracted from the layout so the layout
// itself can stay a server component and export metadata (noindex) —
// client components can't export Next's metadata object.

function DashboardShellInner({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const { info } = useBilling();
  // While the workspace is closed there is nothing to navigate to: the
  // gate below shows the terms or the prices, and a way to sign out.
  const closed = !!info && (info.needs_terms || !isOpen(info.state));
  const router = useRouter();
  const t = useTranslations("DashboardShell");
  usePreloadViews();

  // Sidebar drawer state — only used on mobile. On lg+ the sidebar is
  // always visible and this stays at `false` (ignored by the component).
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const closeSidebar = useCallback(() => setSidebarOpen(false), []);

  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
    }
  }, [user, loading, router]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">{t("loading")}</p>
        </div>
      </div>
    );
  }

  if (!user) return null;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background">
      {/* Reports this tab's online/away presence once we know a user is
          signed in. Headless — renders nothing. */}
      <PresenceHeartbeat />
      {/* Notes the login, and logs out a browser nobody uses. */}
      <SessionGuard />
      {/* Desktop alerts for new customer messages (opt-in via Settings →
          Your profile). Headless — renders nothing. */}
      <BrowserNotificationsListener />
      {!closed && <Header onOpenSidebar={() => setSidebarOpen(true)} />}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!closed && <Sidebar open={sidebarOpen} onClose={closeSidebar} />}
        {/* Thinner horizontal padding on mobile so cards have room to breathe. */}
        <main className="min-w-0 flex-1 overflow-y-auto p-4 sm:p-6">
          {/* Above every page: writes are being rejected and here's why.
              Renders nothing unless the account/role failed to resolve. */}
          <AccountAccessAlert />
          <div className="page-enter">
            <WorkspaceGate>{children}</WorkspaceGate>
          </div>
        </main>
      </div>
    </div>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <BillingProvider>
        <DashboardShellInner>{children}</DashboardShellInner>
      </BillingProvider>
    </AuthProvider>
  );
}
