"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, X } from "lucide-react";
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
  periodAmount,
  type AiAddon,
  type AiPack,
  type PlanAccess,
  type PlatformSettings,
} from "@/lib/platform/plan";
import { cn } from "@/lib/utils";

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
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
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

/** Months paid for; 0 is add-ons bought before the renewal date. */
const MONTHS = ["1", "12", "24", "36", "0"] as const;
const METHODS = ["bank_transfer", "cash", "other"] as const;

export function PaymentDialog({
  client,
  settings,
  packs,
  onClose,
  onSaved,
}: {
  client: PlatformClient;
  settings: PlatformSettings;
  packs: AiPack[];
  onClose: () => void;
  onSaved: (changes: Partial<PlatformClient>) => void;
}) {
  const t = useTranslations("Clients");
  const locale = useLocale();
  const { saving, save } = useSave(onSaved);
  const [months, setMonths] = useState<(typeof MONTHS)[number]>(
    (client.requested_period ?? client.billing_period) === "monthly" ? "1" : "12",
  );
  const monthly = months === "1";
  const price = periodAmount(monthly ? "monthly" : "yearly", settings, packs, client);
  // Follows the price until the owner types their own amount.
  const [typedAmount, setTypedAmount] = useState<string | null>(null);
  const [method, setMethod] = useState<(typeof METHODS)[number]>("bank_transfer");
  const amount =
    typedAmount ??
    (price === null || months === "0"
      ? ""
      : String(Math.round(price * (monthly ? 1 : Number(months) / 12) * 100) / 100));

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
          { months: Number(months), amount: Number(amount), method },
          t(months === "0" ? "addonPaymentSaved" : "paymentSaved", { name: client.name }),
        )
      }
    >
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="payment-months">{t("paidFor")}</Label>
          <Select
            items={MONTHS.map((m) => ({ value: m, label: t("months", { count: Number(m) }) }))}
            value={months}
            onValueChange={(v) => setMonths(v as (typeof MONTHS)[number])}
          >
            <SelectTrigger id="payment-months" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {MONTHS.map((m) => (
                <SelectItem key={m} value={m}>
                  {t("months", { count: Number(m) })}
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
      {client.requested_period && (
        <p className="text-sm text-foreground">{t(`wants_${client.requested_period}`)}</p>
      )}
      {months === "0" ? (
        <p className="text-sm text-muted-foreground">{t("addonOnlyHint")}</p>
      ) : price !== null && (
        <p className="text-sm text-muted-foreground">
          {t(monthly ? "billHintMonthly" : "billHint", {
            amount: formatMoney(price, settings.currency, locale),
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

function OptionList<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: T; title: string; hint: string; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(v) => onChange(v as T)}
      aria-label={label}
      className="gap-3"
    >
      {options.map((option) => (
        <Label key={option.value} className="flex items-start gap-3 font-normal">
          <RadioGroupItem value={option.value} disabled={option.disabled} className="mt-0.5" />
          <span>
            <span className="block text-sm font-medium text-foreground">{option.title}</span>
            <span className="mt-1 block text-xs leading-normal text-muted-foreground">
              {option.hint}
            </span>
          </span>
        </Label>
      ))}
    </RadioGroup>
  );
}

function ExtraCreditsField({
  value,
  onChange,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  const t = useTranslations("Clients");
  return (
    <div className="space-y-2">
      <Label htmlFor="ai-extra">{t("addCredits")}</Label>
      <Input
        id="ai-extra"
        type="number"
        min={0}
        max={1000000}
        step={1}
        placeholder="0"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-32"
      />
      <p className="text-xs text-muted-foreground">{children}</p>
    </div>
  );
}

/** Whose AI key the AI agent runs on, and extra credits for it. */
export function AgentDialog({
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
  const locale = useLocale();
  const { saving, save } = useSave(onSaved);
  const [extra, setExtra] = useState(client.agent_topup_requested?.toString() ?? "");
  const offer = settings.agent_topups.find((o) => o.credits === Number(extra));

  return (
    <FormDialog
      title={t("agentTitle", { name: client.name })}
      description={t("agentDescription")}
      submitLabel={t("save")}
      saving={saving}
      onClose={onClose}
      onSubmit={() =>
        save(
          "PATCH",
          `/api/platform/clients/${client.id}`,
          { add_agent_credits: Number(extra) },
          t("saved", { name: client.name }),
        )
      }
    >
      {client.agent_topup_requested !== null && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
          {t("asksForAgentCredits", { count: client.agent_topup_requested })}
        </p>
      )}
      <ExtraCreditsField value={extra} onChange={setExtra}>
        {t("creditsNow", {
          used: client.agent_used,
          monthly: settings.ai_included_credits,
          extra: client.agent_extra_credits,
        })}{" "}
        {offer &&
          t("topupOffer", {
            credits: offer.credits,
            price: formatMoney(offer.price, settings.currency, locale),
          })}
      </ExtraCreditsField>
    </FormDialog>
  );
}

/** The AI pack: on trial, unlocked with a pack, or locked, and extra credits. */
export function AiDialog({
  client,
  settings,
  packs,
  onClose,
  onSaved,
}: {
  client: PlatformClient;
  settings: PlatformSettings;
  packs: AiPack[];
  onClose: () => void;
  onSaved: (changes: Partial<PlatformClient>) => void;
}) {
  const t = useTranslations("Clients");
  const locale = useLocale();
  const { saving, save } = useSave(onSaved);
  const hasPack = client.ai_addon === "paid" || client.ai_addon === "free";
  const [ai, setAi] = useState<AiAddon>(
    client.ai_requested && !hasPack && packs.length > 0
      ? "paid"
      : client.ai_addon,
  );
  const [packId, setPackId] = useState(
    client.ai_requested_pack_id ?? client.ai_pack_id ?? packs[0]?.id ?? "",
  );
  const [extra, setExtra] = useState(
    client.ai_topup_requested ? (settings.ai_topup_credits?.toString() ?? "") : "",
  );
  const unlocked = ai === "paid" || ai === "free";
  const pack = unlocked ? packs.find((p) => p.id === packId) : undefined;
  const asked = packs.find((p) => p.id === client.ai_requested_pack_id);
  const oldPrice =
    client.ai_addon === "paid"
      ? (packs.find((p) => p.id === client.ai_pack_id)?.yearly_price ?? 0)
      : 0;
  const describe = (p: AiPack) =>
    t("packOption", {
      name: p.name,
      credits: p.monthly_credits,
      price: formatMoney(p.yearly_price, settings.currency, locale),
    });
  const options = packs.map((p) => ({ value: p.id, label: describe(p) }));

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
          {
            ai_addon: ai,
            ai_pack_id: packId,
            add_ai_credits: ai === "trial" || pack ? Number(extra) : 0,
          },
          t("saved", { name: client.name }),
        )
      }
    >
      {(client.ai_requested || client.ai_topup_requested) && (
        <p className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
          {[
            client.ai_requested &&
              (asked ? t("asksForPack", { name: asked.name }) : t("asksForAi")),
            client.ai_topup_requested && t("asksForCredits"),
          ]
            .filter(Boolean)
            .join(". ")}
        </p>
      )}
      <OptionList
        label={t("changeAi")}
        value={ai}
        onChange={setAi}
        options={AI_ADDON.map((value) => {
          const noPacks = (value === "paid" || value === "free") && packs.length === 0;
          return {
            value,
            title: t(`aiOption_${value}`),
            hint: noPacks ? t("noPacks") : t(`aiOption_${value}_hint`),
            disabled: noPacks,
          };
        })}
      />
      {unlocked && (
        <div className="min-w-0 space-y-2">
          <Label htmlFor="ai-pack">{t("pack")}</Label>
          <Select
            items={options}
            value={packId}
            onValueChange={(v) => v && setPackId(v)}
          >
            <SelectTrigger id="ai-pack" className="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {(ai === "trial" || pack) && (
        <ExtraCreditsField value={extra} onChange={setExtra}>
          {pack
            ? t("creditsNow", {
                used: client.pack_used,
                monthly: pack.monthly_credits,
                extra: client.ai_extra_credits,
              })
            : t("trialLeft", { count: client.ai_extra_credits })}{" "}
          {pack &&
            settings.ai_topup_credits !== null &&
            settings.ai_topup_price !== null &&
            t("topupOffer", {
              credits: settings.ai_topup_credits,
              price: formatMoney(settings.ai_topup_price, settings.currency, locale),
            })}
        </ExtraCreditsField>
      )}
      {ai === "paid" && pack && (
        <ChargeHint
          yearlyPrice={pack.yearly_price - oldPrice}
          paidUntil={client.paid_until}
          currency={settings.currency}
        />
      )}
    </FormDialog>
  );
}

/** The one Claude key that all clients' AI runs on. */
export function AiKeyDialog({
  connected,
  onClose,
  onSaved,
}: {
  connected: boolean;
  onClose: () => void;
  onSaved: (data: { connected: boolean }) => void;
}) {
  const t = useTranslations("Clients");
  const { saving, save } = useSave(onSaved);
  const [key, setKey] = useState("");
  const [confirming, setConfirming] = useState(false);
  const url = "/api/platform/ai-key";

  return (
    <FormDialog
      title={t("aiKey")}
      description={t("aiKeyDescription")}
      submitLabel={t(connected ? "aiKeyReplace" : "aiKeyConnect")}
      saving={saving}
      onClose={onClose}
      onSubmit={() => save("PUT", url, { api_key: key }, t("aiKeySaved"))}
    >
      <p className="flex items-center gap-2 text-sm text-foreground">
        <span
          className={cn("size-2 rounded-full", connected ? "bg-emerald-500" : "bg-amber-500")}
          aria-hidden="true"
        />
        {t(connected ? "aiKeyConnected" : "aiKeyNotConnected")}
      </p>
      <div className="space-y-2">
        <Label htmlFor="claude-key">{t(connected ? "aiKeyNew" : "aiKeyField")}</Label>
        <Input
          id="claude-key"
          type="password"
          required
          autoComplete="off"
          placeholder="sk-ant-..."
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          {t.rich("aiKeyHint", {
            link: (chunks) => (
              <a
                href="https://platform.claude.com/settings/keys"
                target="_blank"
                rel="noopener noreferrer"
                className="font-medium text-primary underline-offset-2 hover:underline"
              >
                {chunks}
              </a>
            ),
          })}
        </p>
      </div>
      {connected && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          <p className="min-w-0 flex-1 text-sm text-muted-foreground">
            {confirming && t("aiKeyDisconnectWarning")}
          </p>
          <Button
            type="button"
            variant={confirming ? "destructive" : "ghost"}
            size="sm"
            disabled={saving}
            onClick={() =>
              confirming ? save("DELETE", url, {}, t("aiKeyDisconnected")) : setConfirming(true)
            }
          >
            {t("aiKeyDisconnect")}
          </Button>
        </div>
      )}
    </FormDialog>
  );
}

interface PackForm {
  id?: string;
  name: string;
  credits: string;
  price: string;
}

/** What clients get and can buy: AI agent credits, and AI packs. */
export function AiPacksDialog({
  settings,
  packs,
  onClose,
  onSaved,
}: {
  settings: PlatformSettings;
  packs: AiPack[];
  onClose: () => void;
  onSaved: (
    data: { packs: AiPack[] } & Pick<
      PlatformSettings,
      | "ai_included_credits"
      | "agent_topups"
      | "ai_trial_credits"
      | "ai_topup_credits"
      | "ai_topup_price"
    >,
  ) => void;
}) {
  const t = useTranslations("Clients");
  const { saving, save } = useSave(onSaved);
  const [rows, setRows] = useState<PackForm[]>(
    packs.length > 0
      ? packs.map((p) => ({
          id: p.id,
          name: p.name,
          credits: String(p.monthly_credits),
          price: String(p.yearly_price),
        }))
      : [{ name: "", credits: "", price: "" }],
  );
  const [included, setIncluded] = useState(String(settings.ai_included_credits));
  const [trial, setTrial] = useState(String(settings.ai_trial_credits));
  const [offers, setOffers] = useState(
    settings.agent_topups.map((o) => ({ credits: String(o.credits), price: String(o.price) })),
  );
  const editOffer = (index: number, change: { credits?: string; price?: string }) =>
    setOffers((list) => list.map((o, i) => (i === index ? { ...o, ...change } : o)));
  const [topupCredits, setTopupCredits] = useState(settings.ai_topup_credits?.toString() ?? "");
  const [topupPrice, setTopupPrice] = useState(settings.ai_topup_price?.toString() ?? "");
  const edit = (index: number, change: Partial<PackForm>) =>
    setRows((list) => list.map((r, i) => (i === index ? { ...r, ...change } : r)));
  const number = (value: string) => (value.trim() === "" ? null : Number(value));

  return (
    <FormDialog
      title={t("aiPacks")}
      description={t("aiPacksDescription")}
      submitLabel={t("save")}
      saving={saving}
      onClose={onClose}
      onSubmit={() =>
        save(
          "PUT",
          "/api/platform/ai-packs",
          {
            packs: rows.map((r) => ({
              id: r.id,
              name: r.name,
              monthly_credits: Number(r.credits),
              yearly_price: Number(r.price),
            })),
            included_credits: Number(included),
            agent_topups: offers.map((o) => ({
              credits: Number(o.credits),
              price: Number(o.price),
            })),
            trial_credits: Number(trial),
            topup_credits: number(topupCredits),
            topup_price: number(topupPrice),
          },
          t("packsSaved"),
        )
      }
    >
      <h3 className="text-sm font-semibold text-foreground">{t("agentSection")}</h3>
      <div className="space-y-2">
        <Label htmlFor="included-credits">{t("includedCredits")}</Label>
        <Input
          id="included-credits"
          type="number"
          min={1}
          step={1}
          required
          value={included}
          onChange={(e) => setIncluded(e.target.value)}
          className="w-32"
        />
      </div>
      <div className="space-y-2">
        <div className="grid grid-cols-[1fr_1fr_2rem] gap-2 text-xs font-medium text-muted-foreground">
          <span>{t("agentTopups")}</span>
          <span>{t("topupPrice", { currency: settings.currency })}</span>
        </div>
        {offers.map((offer, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_2rem] gap-2">
            <Input
              required
              type="number"
              min={1}
              step={1}
              aria-label={t("agentTopups")}
              value={offer.credits}
              onChange={(e) => editOffer(i, { credits: e.target.value })}
            />
            <Input
              required
              type="number"
              min={0}
              step="0.01"
              aria-label={t("topupPrice", { currency: settings.currency })}
              value={offer.price}
              onChange={(e) => editOffer(i, { price: e.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("removePack", { name: offer.credits })}
              onClick={() => setOffers((list) => list.filter((_, n) => n !== i))}
            >
              <X className="size-4" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={offers.length >= 20}
          onClick={() => setOffers((list) => [...list, { credits: "", price: "" }])}
        >
          {t("addSize")}
        </Button>
      </div>
      <h3 className="border-t border-border pt-4 text-sm font-semibold text-foreground">
        {t("packSection")}
      </h3>
      <div className="space-y-2">
        <Label htmlFor="trial-credits">{t("trialCredits")}</Label>
        <Input
          id="trial-credits"
          type="number"
          min={0}
          step={1}
          required
          value={trial}
          onChange={(e) => setTrial(e.target.value)}
          className="w-32"
        />
      </div>
      <div className="space-y-2">
        <div className="grid grid-cols-[1fr_6.5rem_6.5rem_2rem] gap-2 text-xs font-medium text-muted-foreground">
          <span>{t("packName")}</span>
          <span>{t("packCredits")}</span>
          <span>{t("packPrice", { currency: settings.currency })}</span>
        </div>
        {rows.map((row, i) => (
          <div key={row.id ?? `new-${i}`} className="grid grid-cols-[1fr_6.5rem_6.5rem_2rem] gap-2">
            <Input
              required
              maxLength={60}
              aria-label={t("packName")}
              value={row.name}
              onChange={(e) => edit(i, { name: e.target.value })}
            />
            <Input
              required
              type="number"
              min={1}
              step={1}
              aria-label={t("packCredits")}
              value={row.credits}
              onChange={(e) => edit(i, { credits: e.target.value })}
            />
            <Input
              required
              type="number"
              min={0}
              step="0.01"
              aria-label={t("packPrice", { currency: settings.currency })}
              value={row.price}
              onChange={(e) => edit(i, { price: e.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("removePack", { name: row.name })}
              onClick={() => setRows((list) => list.filter((_, n) => n !== i))}
            >
              <X className="size-4" />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={rows.length >= 20}
          onClick={() => setRows((list) => [...list, { name: "", credits: "", price: "" }])}
        >
          {t("addPack")}
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="topup-credits">{t("topupCredits")}</Label>
          <Input
            id="topup-credits"
            type="number"
            min={1}
            step={1}
            required={topupPrice !== ""}
            value={topupCredits}
            onChange={(e) => setTopupCredits(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="topup-price">
            {t("topupPrice", { currency: settings.currency })}
          </Label>
          <Input
            id="topup-price"
            type="number"
            min={0}
            step="0.01"
            required={topupCredits !== ""}
            value={topupPrice}
            onChange={(e) => setTopupPrice(e.target.value)}
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">{t("creditMeaning")}</p>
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
      <OptionList
        label={t("changeAccess")}
        value={access}
        onChange={setAccess}
        options={ACCESS.map((value) => ({
          value,
          title: t(`access_${value}`),
          hint: t(`access_${value}_hint`),
        }))}
      />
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
    monthly: settings.monthly_price?.toString() ?? "",
    trialDays: String(settings.trial_days),
    extra: settings.extra_number_price?.toString() ?? "",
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
            monthly_price: price(form.monthly),
            trial_days: Number(form.trialDays),
            extra_number_price: price(form.extra),
            contact_whatsapp: form.phone,
            payment_instructions: form.instructions,
          },
          t("pricesSaved"),
        )
      }
    >
      <div className="grid grid-cols-2 items-end gap-4">
        <div className="space-y-2">
          <Label htmlFor="price-monthly">{t("monthlyPrice")}</Label>
          <Input
            id="price-monthly"
            type="number"
            min={0}
            step="0.01"
            value={form.monthly}
            onChange={set("monthly")}
          />
        </div>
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
        <Label htmlFor="trial-days">{t("trialDays")}</Label>
        <Input
          id="trial-days"
          type="number"
          min={0}
          max={90}
          step={1}
          required
          value={form.trialDays}
          onChange={set("trialDays")}
          className="w-24"
        />
        <p className="text-xs text-muted-foreground">{t("trialDaysHint")}</p>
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
