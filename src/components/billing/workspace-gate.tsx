"use client";

import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, LockKeyhole, LogOut } from "lucide-react";
import Link from "next/link";

import type { BillingInfo } from "@/app/api/billing/route";
import { TermsScreen } from "@/components/billing/terms-screen";
import { PlanChoice } from "@/components/billing/plan-choice";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useBilling } from "@/hooks/use-billing";
import {
  DUE_SOON_DAYS,
  GRACE_DAYS,
  addDays,
  creditLevel,
  daysUntil,
  formatDay,
  isOpen,
  trialDaysLeft,
  type AiCredits,
  type CreditBalance,
} from "@/lib/platform/plan";

/**
 * Asks a new client to accept the terms, then shows how to pay instead of
 * the page while the workspace is closed, and
 * a reminder above it when payment is due. This is only what people see:
 * the database and the API routes do the actual locking.
 */
export function WorkspaceGate({ children }: { children: ReactNode }) {
  const { info } = useBilling();
  if (info?.needs_terms) return <TermsScreen info={info} />;
  if (info && !isOpen(info.state)) return <ClosedScreen info={info} />;
  return (
    <>
      {info?.state === "trial" && <TrialReminder info={info} />}
      {info && <PaymentReminder info={info} />}
      {info && <CreditsReminder info={info} balance="agent" credits={info.agent_credits} />}
      {info?.has_ai && (
        <CreditsReminder info={info} balance="pack" credits={info.pack_credits} />
      )}
      {children}
    </>
  );
}

const REMINDER =
  "mb-4 sm:mb-6 border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200";

/** AI credits running low, or gone. Everyone needs to know the AI stopped. */
function CreditsReminder({
  info,
  balance,
  credits,
}: {
  info: BillingInfo;
  balance: CreditBalance;
  credits: AiCredits | null;
}) {
  const t = useTranslations("Billing");
  // A trial ending is shown on the pages it locks.
  const level = credits && credits.monthly > 0 ? creditLevel(balance, credits) : "ok";
  if (level === "ok" || (level === "low" && !info.can_manage)) return null;

  return (
    <Alert className={REMINDER}>
      <AlertTitle>
        {t(level === "out" ? `${balance}OutTitle` : `${balance}LowTitle`)}
      </AlertTitle>
      <AlertDescription className="text-amber-900 dark:text-amber-200">
        {t(level === "out" ? `${balance}OutBody` : `${balance}LowBody`)}{" "}
        {info.can_manage && (
          <Link
            href="/settings?tab=billing"
            className="font-medium underline underline-offset-2"
          >
            {t(balance === "agent" ? "addCredits" : "moreCredits")}
          </Link>
        )}
      </AlertDescription>
    </Alert>
  );
}

function TrialReminder({ info }: { info: BillingInfo }) {
  const t = useTranslations("Billing");
  if (!info.trial_ends_at) return null;
  return (
    <Alert className="mb-4 sm:mb-6">
      <AlertTitle>{t("trialTitle", { days: trialDaysLeft(info.trial_ends_at) })}</AlertTitle>
      <AlertDescription>
        {t("trialBody")}{" "}
        {info.can_manage && (
          <Link
            href="/settings?tab=billing"
            className="font-medium text-foreground underline underline-offset-2"
          >
            {t("seePrices")}
          </Link>
        )}
      </AlertDescription>
    </Alert>
  );
}

function PaymentReminder({ info }: { info: BillingInfo }) {
  const t = useTranslations("Billing");
  const locale = useLocale();
  if (!info.can_manage || !info.paid_until) return null;
  const late = info.state === "late";
  if (!late && daysUntil(info.paid_until) > DUE_SOON_DAYS[info.billing_period]) return null;

  return (
    <Alert className={REMINDER}>
      <AlertTitle>
        {t(late ? "lateTitle" : "dueSoonTitle", { date: formatDay(info.paid_until, locale) })}
      </AlertTitle>
      <AlertDescription className="text-amber-900 dark:text-amber-200">
        {t("lockWarning", {
          date: formatDay(addDays(info.paid_until, GRACE_DAYS), locale),
        })}{" "}
        <Link href="/settings?tab=billing" className="font-medium underline underline-offset-2">
          {t("seeHowToPay")}
        </Link>
      </AlertDescription>
    </Alert>
  );
}

function ClosedScreen({ info }: { info: BillingInfo }) {
  const t = useTranslations("Billing");
  const { signOut } = useAuth();
  const { refresh } = useBilling();
  const [checking, setChecking] = useState(false);
  const reason =
    info.state === "pending" || info.state === "trial_ended" ? info.state : "locked";

  const check = async () => {
    setChecking(true);
    await refresh();
    setChecking(false);
  };

  return (
    <section className="mx-auto max-w-lg py-8 sm:py-16">
      <div className="rounded-lg border border-border bg-card p-6">
        <LockKeyhole className="size-6 text-muted-foreground" aria-hidden />
        <h1 className="mt-4 text-lg font-semibold text-foreground">
          {t(`${reason}Title`)}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t(`${reason}Body`)}
        </p>

        {info.can_manage ? (
          <div className="mt-5 border-t border-border pt-5">
            <PlanChoice info={info} />
          </div>
        ) : (
          <p className="mt-5 border-t border-border pt-5 text-sm text-foreground">
            {t("askAdmin")}
          </p>
        )}

        <div className="mt-6 flex flex-wrap gap-2">
          <Button onClick={check} disabled={checking}>
            {checking && <Loader2 className="size-4 animate-spin" />}
            {t("checkAgain")}
          </Button>
          <Button variant="ghost" onClick={() => void signOut()}>
            <LogOut className="size-4" aria-hidden />
            {t("signOut")}
          </Button>
        </div>
      </div>
    </section>
  );
}
