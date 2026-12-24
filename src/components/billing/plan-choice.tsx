"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";

import type { BillingInfo } from "@/app/api/billing/route";
import { HowToPay } from "@/components/billing/how-to-pay";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useBilling } from "@/hooks/use-billing";
import { BILLING_PERIODS, formatMoney, type BillingPeriod } from "@/lib/platform/plan";
import { cn } from "@/lib/utils";

/**
 * Pay monthly or yearly, then how to pay. The choice is saved, so the
 * platform owner knows which payment to expect.
 */
export function PlanChoice({ info }: { info: BillingInfo }) {
  const t = useTranslations("Billing");
  const locale = useLocale();
  const { refresh } = useBilling();
  const [picked, setPicked] = useState<BillingPeriod | null>(info.requested_period);
  const money = (amount: number) => formatMoney(amount, info.settings.currency, locale);
  const { monthly_amount: monthly, yearly_amount: yearly } = info;
  const saving =
    monthly && yearly !== null ? Math.round((1 - yearly / (monthly * 12)) * 100) : 0;

  async function pick(period: BillingPeriod) {
    const before = picked;
    setPicked(period);
    try {
      const res = await fetch("/api/billing/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ period }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error);
      await refresh();
    } catch (err) {
      setPicked(before);
      toast.error((err instanceof Error && err.message) || t("requestFailed"));
    }
  }

  return (
    <div className="space-y-5">
      <RadioGroup
        value={picked ?? ""}
        onValueChange={(value) => void pick(value as BillingPeriod)}
        aria-label={t("choosePeriod")}
        className="grid gap-3 sm:grid-cols-2"
      >
        {BILLING_PERIODS.map((period) => {
          const amount = period === "monthly" ? monthly : yearly;
          return (
            <Label
              key={period}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-lg border p-4 font-normal",
                picked === period ? "border-primary bg-primary/5" : "border-border",
              )}
            >
              <RadioGroupItem value={period} className="mt-0.5" />
              <span className="space-y-1">
                <span className="block text-sm font-medium text-foreground">
                  {t(`period_${period}`)}
                </span>
                <span className="block text-base font-semibold tabular-nums text-foreground">
                  {amount === null
                    ? t("priceNotSet")
                    : t(period === "monthly" ? "pricePerMonth" : "pricePerYear", {
                        price: money(amount),
                      })}
                </span>
                {period === "yearly" && yearly !== null && (
                  <span className="block text-xs leading-normal text-muted-foreground">
                    {t("sameAsMonthly", { price: money(yearly / 12) })}
                    {saving > 0 && ` ${t("youSave", { percent: saving })}`}
                  </span>
                )}
              </span>
            </Label>
          );
        })}
      </RadioGroup>
      <p className="text-sm text-muted-foreground">
        {t("planIncludes", {
          numbers: info.included_numbers,
          credits: info.settings.ai_included_credits,
        })}
      </p>
      {picked && (
        <div className="space-y-3 border-t border-border pt-5">
          <h2 className="text-sm font-semibold text-foreground">{t("howToPay")}</h2>
          <HowToPay info={info} period={picked} />
        </div>
      )}
    </div>
  );
}
