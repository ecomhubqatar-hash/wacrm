"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import type { PlatformClient } from "@/app/api/platform/clients/route";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  AI_ADDON,
  addDays,
  addonUntilRenewal,
  formatDay,
  formatMoney,
  yearlyAmount,
  type AiAddon,
  type PlanAccess,
  type PlatformSettings,
} from "@/lib/platform/plan";

/** Sends the request, shows the outcome, and hands back what was saved. */
function useSave<T>(onSaved: (data: T) => void) {
  const t = useTranslations("Clients");
  const [saving, setSaving] = useState(false);
  async function save(method: string, url: string, body: unknown, message: string) {
    setSaving(true);
    try {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast.success(message);
      onSaved(data as T);
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t("saveFailed"));
      setSaving(false);
    }
  }
  return { saving, save };
}

function FormDialog({
  title,
  description,
  submitLabel,
  saving,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  description: string;
  submitLabel: string;
  saving: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("Clients");
  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <form
          className="grid gap-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            onSubmit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          {children}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              {t("cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Years paid for; 0 is add-ons bought before the renewal date. */
const YEARS = ["1", "2", "3", "0"] as const;
const METHODS = ["bank_transfer", "cash", "other"] as const;

export function PaymentDialog({
  client,
  settings,
  onClose,
  onSaved,
}: {
  client: PlatformClient;
  settings: PlatformSettings;
  onClose: () => void;
  onSaved: (changes: Partial<PlanAccess>) => void;
}) {
  const t = useTranslations("Clients");
  const locale = useLocale();
  const { saving, save } = useSave(onSaved);
  const yearly = yearlyAmount(settings, client);
  const [years, setYears] = useState<(typeof YEARS)[number]>("1");
  // Follows the price until the owner types their own amount.
  const [typedAmount, setTypedAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<(typeof METHODS)[number]>("bank_transfer");
  const amount =
    typedAmount ??
    (yearly === null || years === "0"
      ? ""
      : String(Math.round(yearly * Number(years) * 100) / 100));

  return (
    <FormDialog
      title={t("paymentTitle", { name: client.name })}
      description={t("paymentDescription")}
      submitLabel={t("recordPayment")}
      saving={saving}
      onClose={onClose}
      onSubmit={() =>
        save(
          "POST",
          `/api/platform/clients/${client.id}/payments`,
          { years: Number(years), amount: Number(amount), method },
          t(years === "0" ? "addonPaymentSaved" : "paymentSaved", { name: client.name }),
        )
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="payment-years">{t("paidFor")}</Label>
          <Select
            items={YEARS.map((y) => ({ value: y, label: t("years", { count: Number(y) }) }))}
            value={years}
            onValueChange={(v) => setYears(v as (typeof YEARS)[number])}
          >
            <SelectTrigger id="payment-years" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {YEARS.map((y) => (
                <SelectItem key={y} value={y}>
                  {t("years", { count: Number(y) })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="payment-amount">
            {t("amount", { currency: settings.currency })}
          </Label>
          <Input
            id="payment-amount"
            type="number"
            min={0}
            step="0.01"
            required
            value={amount}
            onChange={(e) => setTypedAmount(e.target.value)}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="payment-method">{t("method")}</Label>
        <Select
          items={METHODS.map((m) => ({ value: m, label: t(`method_${m}`) }))}
          value={method}
          onValueChange={(v) => setMethod(v as (typeof METHODS)[number])}
        >
          <SelectTrigger id="payment-method" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {METHODS.map((m) => (
              <SelectItem key={m} value={m}>
                {t(`method_${m}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {years === "0" ? (
        <p className="text-sm text-muted-foreground">{t("addonOnlyHint")}</p>
      ) : yearly !== null && (
        <p className="text-sm text-muted-foreground">
          {t("billHint", {
            amount: formatMoney(yearly, settings.currency, locale),
          })}
        </p>
      )}
    </FormDialog>
  );
}

/** What to ask for when an add-on starts before the renewal date. */
export function ChargeHint({
  yearlyPrice,
  paidUntil,
  currency,
}: {
  yearlyPrice: number;
  paidUntil: string | null;
  currency: string;
}) {
  const t = useTranslations("Clients");
  const locale = useLocale();
  if (!paidUntil || yearlyPrice <= 0) return null;
  const { months, amount } = addonUntilRenewal(yearlyPrice, paidUntil);
  if (months === 0) return null;
  return (
    <p className="text-sm text-muted-foreground">
      {t("chargeUntilRenewal", {
        amount: formatMoney(amount, currency, locale),
        months,
        date: formatDay(paidUntil, locale),
      })}
    </p>
  );
}

/** Lock the AI features, or unlock them paid or free. */
export function AiDialog({
  client,
  settings,
  onClose,
  onSaved,
}: {
  client: PlatformClient;
  settings: PlatformSettings;
  onClose: () => void;
  onSaved: (changes: Partial<PlatformClient>) => void;
}) {
  const t = useTranslations("Clients");
  const { saving, save } = useSave(onSaved);
  const [ai, setAi] = useState(
    client.ai_requested && client.ai_addon === "off" ? "paid" : client.ai_addon,
  );

  return (
    <FormDialog
      title={t("aiTitle", { name: client.name })}
      description={t("aiDescription")}
      submitLabel={t("save")}
      saving={saving}
      onClose={onClose}
      onSubmit={() =>
        save(
          "PATCH",
          `/api/platform/clients/${client.id}`,
          { ai_addon: ai },
          t("saved", { name: client.name }),
        )
      }
    >
      {client.ai_requested && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">{t("asksForAi")}</p>
      )}
      <RadioGroup
        value={ai}
        onValueChange={(v) => setAi(v as AiAddon)}
        aria-label={t("changeAi")}
        className="gap-3"
      >
        {AI_ADDON.map((option) => (
          <Label key={option} className="flex items-start gap-3 font-normal">
            <RadioGroupItem value={option} className="mt-0.5" />
            <span>
              <span className="block text-sm font-medium text-foreground">
                {t(`aiOption_${option}`)}
              </span>
              <span className="mt-1 block text-xs leading-normal text-muted-foreground">
                {t(`aiOption_${option}_hint`)}
              </span>
            </span>
          </Label>
        ))}
      </RadioGroup>
      {ai === "paid" && client.ai_addon !== "paid" && settings.ai_addon_price !== null && (
        <ChargeHint
          yearlyPrice={settings.ai_addon_price}
          paidUntil={client.paid_until}
          currency={settings.currency}
        />
      )}
    </FormDialog>
  );
}

const ACCESS = ["until", "open", "locked"] as const;
type Access = (typeof ACCESS)[number];

/** Open until a date (a trial, say), open with no end, or locked. */
export function AccessDialog({
  client,
  onClose,
  onSaved,
}: {
  client: PlatformClient;
  onClose: () => void;
  onSaved: (changes: PlanAccess) => void;
}) {
  const t = useTranslations("Clients");
  const { saving, save } = useSave(onSaved);
  const today = new Date().toISOString().slice(0, 10);
  const [access, setAccess] = useState<Access>(
    client.status === "locked"
      ? "locked"
      : client.status === "active" && !client.paid_until
        ? "open"
        : "until",
  );
  const [date, setDate] = useState(client.paid_until ?? addDays(today, 14));

  return (
    <FormDialog
      title={t("accessTitle", { name: client.name })}
      description={t("accessDescription")}
      submitLabel={t("save")}
      saving={saving}
      onClose={onClose}
      onSubmit={() =>
        save(
          "PATCH",
          `/api/platform/clients/${client.id}`,
          access === "locked"
            ? { status: "locked" }
            : { status: "active", paid_until: access === "until" ? date : null },
          t("saved", { name: client.name }),
        )
      }
    >
      <RadioGroup
        value={access}
        onValueChange={(v) => setAccess(v as Access)}
        aria-label={t("changeAccess")}
        className="gap-3"
      >
        {ACCESS.map((option) => (
          <Label key={option} className="flex items-start gap-3 font-normal">
            <RadioGroupItem value={option} className="mt-0.5" />
            <span>
              <span className="block text-sm font-medium text-foreground">
                {t(`access_${option}`)}
              </span>
              <span className="mt-1 block text-xs leading-normal text-muted-foreground">
                {t(`access_${option}_hint`)}
              </span>
            </span>
          </Label>
        ))}
      </RadioGroup>
      {access === "until" && (
        <div className="space-y-2">
          <Label htmlFor="access-date">{t("endDate")}</Label>
          <Input
            id="access-date"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-44"
          />
        </div>
      )}
    </FormDialog>
  );
}

export function PricesDialog({
  settings,
  onClose,
  onSaved,
}: {
  settings: PlatformSettings;
  onClose: () => void;
  onSaved: (settings: PlatformSettings) => void;
}) {
  const t = useTranslations("Clients");
  const { saving, save } = useSave(onSaved);
  const [form, setForm] = useState({
    currency: settings.currency,
    yearly: settings.yearly_price?.toString() ?? "",
    extra: settings.extra_number_price?.toString() ?? "",
    ai: settings.ai_addon_price?.toString() ?? "",
    phone: settings.contact_whatsapp ? `+${settings.contact_whatsapp}` : "",
    instructions: settings.payment_instructions ?? "",
  });
  const set = (field: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [field]: e.target.value }));
  const price = (value: string) => (value.trim() === "" ? null : Number(value));

  return (
    <FormDialog
      title={t("prices")}
      description={t("pricesDescription")}
      submitLabel={t("save")}
      saving={saving}
      onClose={onClose}
      onSubmit={() =>
        save(
          "PUT",
          "/api/platform/settings",
          {
            currency: form.currency,
            yearly_price: price(form.yearly),
            extra_number_price: price(form.extra),
            ai_addon_price: price(form.ai),
            contact_whatsapp: form.phone,
            payment_instructions: form.instructions,
          },
          t("pricesSaved"),
        )
      }
    >
      <div className="grid grid-cols-2 items-end gap-4">
        <div className="space-y-2">
          <Label htmlFor="price-yearly">{t("yearlyPrice")}</Label>
          <Input
            id="price-yearly"
            type="number"
            min={0}
            step="0.01"
            value={form.yearly}
            onChange={set("yearly")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="price-extra">{t("extraPrice")}</Label>
          <Input
            id="price-extra"
            type="number"
            min={0}
            step="0.01"
            value={form.extra}
            onChange={set("extra")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="price-ai">{t("aiPrice")}</Label>
          <Input
            id="price-ai"
            type="number"
            min={0}
            step="0.01"
            value={form.ai}
            onChange={set("ai")}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="price-currency">{t("currency")}</Label>
          <Input
            id="price-currency"
            required
            maxLength={3}
            pattern="[A-Za-z]{3}"
            value={form.currency}
            onChange={set("currency")}
            className="uppercase"
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="price-phone">{t("contactWhatsapp")}</Label>
        <Input
          id="price-phone"
          type="tel"
          placeholder="+974 5555 5555"
          value={form.phone}
          onChange={set("phone")}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="price-instructions">{t("paymentInstructions")}</Label>
        <Textarea
          id="price-instructions"
          rows={4}
          maxLength={1000}
          placeholder={t("instructionsPlaceholder")}
          value={form.instructions}
          onChange={set("instructions")}
        />
      </div>
    </FormDialog>
  );
}
