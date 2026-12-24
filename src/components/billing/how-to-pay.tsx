"use client";

import { MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";

import type { BillingInfo } from "@/app/api/billing/route";
import { buttonVariants } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";

/** Payment instructions and a WhatsApp link, as set on the Clients page. */
export function HowToPay({ info }: { info: BillingInfo }) {
  const t = useTranslations("Billing");
  const { account } = useAuth();
  const { payment_instructions: instructions, contact_whatsapp: phone } = info.settings;

  return (
    <div className="space-y-3">
      <p className="text-sm whitespace-pre-line text-foreground">
        {instructions ?? t("askHowToPay")}
      </p>
      {phone && (
        <a
          href={`https://wa.me/${phone}?text=${encodeURIComponent(
            t("whatsappMessage", { name: account?.name ?? "" }),
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: "outline" })}
        >
          <MessageCircle className="size-4" aria-hidden />
          {t("messageUs")}
        </a>
      )}
    </div>
  );
}
