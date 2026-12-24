"use client";

import { useTranslations } from "next-intl";

import { creditLevel, type AiCredits, type CreditBalance } from "@/lib/platform/plan";

/** "120 of 300 credits used this month", with a bar. A trial only has credits left. */
export function AiCreditsLine({
  balance,
  credits,
}: {
  balance: CreditBalance;
  credits: AiCredits;
}) {
  const t = useTranslations("Billing");
  const out = creditLevel(balance, credits) === "out";
  if (credits.monthly === 0) {
    return (
      <div className="space-y-1">
        <p className="text-sm font-medium tabular-nums text-foreground">
          {out ? t("trialEndedTitle") : t("trialLeft", { count: credits.extra })}
        </p>
        <p className="text-xs text-muted-foreground">
          {t(out ? "trialEndedBody" : "trialMeaning")}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium tabular-nums text-foreground">
        {t("creditsUsed", { used: credits.used, monthly: credits.monthly })}
        {credits.extra > 0 && (
          <span className="font-normal text-muted-foreground">
            {" "}
            {t("extraLeft", { count: credits.extra })}
          </span>
        )}
      </p>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div
          className="h-full bg-primary"
          style={{ width: `${Math.min(100, (credits.used / credits.monthly) * 100)}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {t(`${balance}${out ? "NoCreditsLeft" : "CreditMeaning"}`)}
      </p>
    </div>
  );
}
