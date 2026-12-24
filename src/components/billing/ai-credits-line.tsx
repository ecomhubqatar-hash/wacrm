"use client";

import { useTranslations } from "next-intl";

import { creditLevel, type AiCredits } from "@/lib/platform/plan";

/** "120 of 2,000 AI credits used this month", with a bar. */
export function AiCreditsLine({ credits }: { credits: AiCredits }) {
  const t = useTranslations("Billing");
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
        {t(creditLevel(credits) === "out" ? "noCreditsLeft" : "creditMeaning")}
      </p>
    </div>
  );
}
