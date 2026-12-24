"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Loader2, LockKeyhole } from "lucide-react";
import { useTranslations } from "next-intl";

import { buttonVariants } from "@/components/ui/button";
import { useBilling } from "@/hooks/use-billing";

/**
 * For pages of the AI pack: shows how to unlock it instead of the page
 * while the workspace has neither a pack nor trial credits. This is only what people see: the database
 * and the API routes do the actual locking.
 */
export function AiGate({ children }: { children: ReactNode }) {
  const t = useTranslations("Billing");
  const { info, loading } = useBilling();
  if (loading) {
    return <Loader2 className="mx-auto my-12 size-6 animate-spin text-muted-foreground" />;
  }
  // No info: billing isn't set up here, so nothing is locked.
  if (!info || info.has_ai) return children;

  const trialEnded = info.ai_addon === "trial";
  return (
    <div className="mt-6 max-w-lg rounded-lg border border-border bg-card p-6">
      <LockKeyhole className="size-6 text-muted-foreground" aria-hidden />
      <h2 className="mt-4 text-lg font-semibold text-foreground">
        {t(trialEnded ? "trialEndedTitle" : "aiLockedTitle")}
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {t(trialEnded ? "trialEndedBody" : "aiDesc")}
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Link href="/settings?tab=billing" className={buttonVariants()}>
          {t("aiSee")}
        </Link>
        <Link href="/agents/guide" className={buttonVariants({ variant: "outline" })}>
          {t("aiGuideLink")}
        </Link>
      </div>
    </div>
  );
}
