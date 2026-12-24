"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Ellipsis, Loader2, Minus, Plus, Search } from "lucide-react";
import { toast } from "sonner";

import type { PlatformClient } from "@/app/api/platform/clients/route";
import {
  AccessDialog,
  AgentDialog,
  AiDialog,
  AiKeyDialog,
  AiPacksDialog,
  ChargeHint,
  PaymentDialog,
  PricesDialog,
} from "@/components/platform/billing-dialogs";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MAX_EXTRA_NUMBERS } from "@/lib/platform/number-limit";
import {
  formatDay,
  formatMoney,
  periodAmount,
  planState,
  type PlanState,
  type AiPack,
  type PlatformSettings,
} from "@/lib/platform/plan";
import { cn } from "@/lib/utils";

const STATE_STYLE: Record<PlanState, string> = {
  trial: "bg-violet-500",
  trial_ended: "bg-sky-500",
  pending: "bg-sky-500",
  active: "bg-emerald-500",
  late: "bg-amber-500",
  locked: "bg-red-500",
};

type OpenDialog = { kind: "numbers" | "payment" | "access" | "agent" | "ai"; client: PlatformClient };

export function ClientsManager() {
  const t = useTranslations("Clients");
  const locale = useLocale();
  const [clients, setClients] = useState<PlatformClient[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const [editingPrices, setEditingPrices] = useState(false);
  const [packs, setPacks] = useState<AiPack[]>([]);
  const [editingPacks, setEditingPacks] = useState(false);
  const [hasKey, setHasKey] = useState(true);
  const [editingKey, setEditingKey] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, prices, aiPacks, key] = await Promise.all([
        fetch("/api/platform/clients"),
        fetch("/api/platform/settings"),
        fetch("/api/platform/ai-packs"),
        fetch("/api/platform/ai-key"),
      ]);
      if (!list.ok || !prices.ok || !aiPacks.ok || !key.ok) throw new Error();
      setClients((await list.json()).clients);
      setPacks((await aiPacks.json()).packs);
      setHasKey((await key.json()).connected);
      setSettings(await prices.json());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (clients ?? []).filter(
      (c) =>
        !q ||
        c.name.toLowerCase().includes(q) ||
        (c.owner_email ?? "").toLowerCase().includes(q),
    );
  }, [clients, query]);

  if (failed) {
    return (
      <div className="rounded-lg border border-border bg-card p-8 text-center">
        <p className="text-sm text-muted-foreground">{t("loadFailed")}</p>
        <Button variant="outline" size="sm" className="mt-3" onClick={load}>
          {t("retry")}
        </Button>
      </div>
    );
  }

  if (!clients || !settings) {
    return (
      <div className="flex justify-center p-12">
        <Loader2
          className="size-6 animate-spin text-muted-foreground"
          aria-label={t("loading")}
        />
      </div>
    );
  }

  const count = (state: PlanState) =>
    clients.filter((c) => planState(c) === state).length;
  const totals = [
    { label: t("totalClients"), value: clients.length },
    { label: t("totalTrial"), value: count("trial") },
    { label: t("totalPending"), value: count("pending") + count("trial_ended") },
    { label: t("totalLate"), value: count("late") },
    {
      label: t("totalNumbers"),
      value: clients.reduce((sum, c) => sum + c.numbers_used, 0),
    },
  ];

  const applyChanges = (id: string, changes: Partial<PlatformClient>) => {
    setClients(
      (list) => list?.map((c) => (c.id === id ? { ...c, ...changes } : c)) ?? null,
    );
    setDialog(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{t("title")}</h1>
          <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setEditingKey(true)}>
            {t("aiKey")}
          </Button>
          <Button variant="outline" onClick={() => setEditingPacks(true)}>
            {t("aiPacks")}
          </Button>
          <Button variant="outline" onClick={() => setEditingPrices(true)}>
            {t("prices")}
          </Button>
        </div>
      </div>

      {!hasKey && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3">
          <p className="text-sm text-foreground">{t("aiKeyMissing")}</p>
          <Button size="sm" onClick={() => setEditingKey(true)}>
            {t("aiKeyConnect")}
          </Button>
        </div>
      )}

      {settings.yearly_price === null && (
        <p className="text-sm text-muted-foreground">{t("noPrices")}</p>
      )}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-5">
        {totals.map((item) => (
          <div key={item.label} className="bg-card px-4 py-3">
            <dt className="text-xs text-muted-foreground">{item.label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {item.value}
            </dd>
          </div>
        ))}
      </dl>

      <div className="relative max-w-sm">
        <Search
          className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("search")}
          aria-label={t("search")}
          className="pl-9"
        />
      </div>

      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("client")}</TableHead>
              <TableHead>{t("status")}</TableHead>
              <TableHead>{t("numbers")}</TableHead>
              <TableHead>{t("ai")}</TableHead>
              <TableHead className="text-right">{t("price")}</TableHead>
              <TableHead className="text-right">{t("team")}</TableHead>
              <TableHead>{t("joined")}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((c) => {
              const state = planState(c);
              const period = c.requested_period ?? c.billing_period;
              const amount = periodAmount(period, settings, packs, c);
              const neverPaid = c.status === "trial" || c.status === "pending";
              const endsAt = c.status === "trial" ? c.trial_ends_at : c.paid_until;
              const pack = packs.find((p) => p.id === c.ai_pack_id);
              const hasPack = c.ai_addon === "paid" || c.ai_addon === "free";
              const asked = packs.find((p) => p.id === c.ai_requested_pack_id);
              const extras = [
                c.free_extra_numbers > 0 && t("freeCount", { count: c.free_extra_numbers }),
                c.paid_extra_numbers > 0 && t("paidCount", { count: c.paid_extra_numbers }),
              ].filter(Boolean);
              return (
                <TableRow key={c.id}>
                  <TableCell>
                    <p className="font-medium text-foreground">{c.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.is_own ? t("you") : c.owner_email}
                    </p>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <p className="flex items-center gap-2 text-foreground">
                      <span
                        className={cn("size-2 rounded-full", STATE_STYLE[state])}
                        aria-hidden="true"
                      />
                      {t(`state_${state}`)}
                    </p>
                    {state !== "pending" && (
                      <p className="text-xs text-muted-foreground">
                        {endsAt
                          ? t("until", { date: formatDay(endsAt, locale) })
                          : state === "active" && t("noEndDate")}
                      </p>
                    )}
                    {c.terms_accepted_at ? (
                      <p
                        className="text-xs text-muted-foreground"
                        title={t("termsDetail", {
                          name: c.terms_accepted_by ?? "",
                          version: c.terms_version ?? "",
                        })}
                      >
                        {t("termsAccepted", { date: formatDay(c.terms_accepted_at, locale) })}
                      </p>
                    ) : (
                      c.terms_required && (
                        <p className="text-xs text-muted-foreground">{t("termsNotAccepted")}</p>
                      )
                    )}
                    {c.requested_period && (neverPaid || state === "locked") && (
                      <button
                        type="button"
                        onClick={() => setDialog({ kind: "payment", client: c })}
                        className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                      >
                        {t(`wants_${c.requested_period}`)}
                      </button>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <p className="tabular-nums text-foreground">
                      {t("usedOfLimit", { used: c.numbers_used, limit: c.number_limit })}
                    </p>
                    {extras.length > 0 && (
                      <p className="text-xs text-muted-foreground">{extras.join(", ")}</p>
                    )}
                    {c.requested_extra_numbers > 0 && (
                      <button
                        type="button"
                        onClick={() => setDialog({ kind: "numbers", client: c })}
                        className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                      >
                        {t("asksFor", { count: c.requested_extra_numbers })}
                      </button>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {c.is_own ? (
                      <p className="text-xs text-muted-foreground">{t("ownAi")}</p>
                    ) : c.status === "trial" ? (
                      <p className="text-xs text-muted-foreground">{t("noAiInTrial")}</p>
                    ) : (
                      <>
                        <p className="text-xs tabular-nums text-foreground">
                          {t("agent")}:{" "}
                          {t("creditsUsed", {
                            used: c.agent_used,
                            monthly: settings.ai_included_credits,
                          })}
                          {c.agent_extra_credits > 0 &&
                            `, ${t("extraCredits", { count: c.agent_extra_credits })}`}
                        </p>
                        <p className="text-xs tabular-nums text-foreground">
                          {t("changeAi")}: {pack && hasPack ? pack.name : t(`ai_${c.ai_addon}`)}
                          {hasPack &&
                            pack &&
                            `, ${t("creditsUsed", { used: c.pack_used, monthly: pack.monthly_credits })}`}
                          {(c.ai_addon === "trial" || (hasPack && pack && c.ai_extra_credits > 0)) &&
                            `, ${t(c.ai_addon === "trial" ? "creditsLeft" : "extraCredits", { count: c.ai_extra_credits })}`}
                        </p>
                      </>
                    )}
                    {c.agent_topup_requested !== null && (
                      <button
                        type="button"
                        onClick={() => setDialog({ kind: "agent", client: c })}
                        className="block text-xs font-medium text-primary underline-offset-2 hover:underline"
                      >
                        {t("asksForAgentCredits", { count: c.agent_topup_requested })}
                      </button>
                    )}
                    {(c.ai_requested || c.ai_topup_requested) && (
                      <button
                        type="button"
                        onClick={() => setDialog({ kind: "ai", client: c })}
                        className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                      >
                        {!c.ai_requested
                          ? t("asksForCredits")
                          : asked
                            ? t("asksForPack", { name: asked.name })
                            : t("asksForAi")}
                      </button>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">
                    {/* Open with no end date means they aren't billed. */}
                    {c.is_own || amount === null || (state === "active" && !c.paid_until)
                      ? "\u2013"
                      : t(period === "monthly" ? "priceMonth" : "priceYear", {
                          price: formatMoney(amount, settings.currency, locale),
                        })}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{c.members}</TableCell>
                  <TableCell className="whitespace-nowrap text-muted-foreground">
                    {new Date(c.created_at).toLocaleDateString(locale, {
                      dateStyle: "medium",
                    })}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1">
                      {!c.is_own && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDialog({ kind: "payment", client: c })}
                        >
                          {t("recordPayment")}
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={t("moreFor", { name: c.name })}
                            />
                          }
                        >
                          <Ellipsis className="size-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-48">
                          <DropdownMenuItem
                            onClick={() => setDialog({ kind: "numbers", client: c })}
                          >
                            {t("changeNumbers")}
                          </DropdownMenuItem>
                          {!c.is_own && (
                            <DropdownMenuItem
                              onClick={() => setDialog({ kind: "agent", client: c })}
                            >
                              {t("agent")}
                            </DropdownMenuItem>
                          )}
                          {!c.is_own && (
                            <DropdownMenuItem
                              onClick={() => setDialog({ kind: "ai", client: c })}
                            >
                              {t("changeAi")}
                            </DropdownMenuItem>
                          )}
                          {!c.is_own && (
                            <DropdownMenuItem
                              onClick={() => setDialog({ kind: "access", client: c })}
                            >
                              {t("changeAccess")}
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
            {visible.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={8}
                  className="py-8 text-center text-muted-foreground"
                >
                  {t("noMatch")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {editingKey && (
        <AiKeyDialog
          connected={hasKey}
          onClose={() => setEditingKey(false)}
          onSaved={({ connected }) => {
            setHasKey(connected);
            setEditingKey(false);
          }}
        />
      )}
      {dialog?.kind === "numbers" && (
        <EditNumbersDialog
          client={dialog.client}
          settings={settings}
          onClose={() => setDialog(null)}
          onSaved={(changes) => applyChanges(dialog.client.id, changes)}
        />
      )}
      {dialog?.kind === "payment" && (
        <PaymentDialog
          client={dialog.client}
          settings={settings}
          packs={packs}
          onClose={() => setDialog(null)}
          onSaved={(changes) => applyChanges(dialog.client.id, changes)}
        />
      )}
      {dialog?.kind === "agent" && (
        <AgentDialog
          client={dialog.client}
          settings={settings}
          onClose={() => setDialog(null)}
          onSaved={(changes) => applyChanges(dialog.client.id, changes)}
        />
      )}
      {dialog?.kind === "ai" && (
        <AiDialog
          client={dialog.client}
          settings={settings}
          packs={packs}
          onClose={() => setDialog(null)}
          onSaved={(changes) => applyChanges(dialog.client.id, changes)}
        />
      )}
      {dialog?.kind === "access" && (
        <AccessDialog
          client={dialog.client}
          onClose={() => setDialog(null)}
          onSaved={(changes) => applyChanges(dialog.client.id, changes)}
        />
      )}
      {editingPacks && (
        <AiPacksDialog
          settings={settings}
          packs={packs}
          onClose={() => setEditingPacks(false)}
          onSaved={({ packs: saved, ...topup }) => {
            setPacks(saved);
            setSettings({ ...settings, ...topup });
            setEditingPacks(false);
          }}
        />
      )}
      {editingPrices && (
        <PricesDialog
          settings={settings}
          onClose={() => setEditingPrices(false)}
          onSaved={(next) => {
            setSettings({ ...settings, ...next });
            setEditingPrices(false);
          }}
        />
      )}
    </div>
  );
}

function EditNumbersDialog({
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
  const [free, setFree] = useState(client.free_extra_numbers);
  const [paid, setPaid] = useState(client.paid_extra_numbers);
  const [saving, setSaving] = useState(false);
  const total = client.included_numbers + paid + free;

  async function save() {
    setSaving(true);
    try {
      const res = await fetch(`/api/platform/clients/${client.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          free_extra_numbers: free,
          paid_extra_numbers: paid,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error);
      toast.success(t("saved", { name: client.name }));
      onSaved(data);
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t("saveFailed"));
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{client.name}</DialogTitle>
          <DialogDescription>{t("dialogDescription")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {client.requested_extra_numbers > 0 && (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground">
              {t("asksFor", { count: client.requested_extra_numbers })}
            </p>
          )}
          <Stepper
            id="free-extra"
            label={t("freeExtra")}
            hint={t("freeHint")}
            value={free}
            onChange={setFree}
          />
          <Stepper
            id="paid-extra"
            label={t("paidExtra")}
            hint={t("paidHint")}
            value={paid}
            onChange={setPaid}
          />
          <p className="border-t border-border pt-3 text-sm text-foreground">
            {t("newLimit", { included: client.included_numbers, total })}
          </p>
          <ChargeHint
            yearlyPrice={(paid - client.paid_extra_numbers) * (settings.extra_number_price ?? 0)}
            paidUntil={client.paid_until}
            currency={settings.currency}
          />
          {total < client.numbers_used && (
            <p className="text-sm text-muted-foreground">
              {t("belowUsed", { used: client.numbers_used })}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            {t("cancel")}
          </Button>
          <Button onClick={save} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            {t("save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stepper({
  id,
  label,
  hint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const t = useTranslations("Clients");
  const set = (next: number) =>
    onChange(Math.min(MAX_EXTRA_NUMBERS, Math.max(0, Math.trunc(next) || 0)));
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <Label htmlFor={id}>{label}</Label>
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          variant="outline"
          size="icon"
          onClick={() => set(value - 1)}
          disabled={value === 0}
          aria-label={t("decrease", { field: label })}
        >
          <Minus className="size-4" />
        </Button>
        <Input
          id={id}
          inputMode="numeric"
          value={value}
          onChange={(e) => set(Number(e.target.value))}
          className="w-16 text-center tabular-nums"
        />
        <Button
          variant="outline"
          size="icon"
          onClick={() => set(value + 1)}
          disabled={value === MAX_EXTRA_NUMBERS}
          aria-label={t("increase", { field: label })}
        >
          <Plus className="size-4" />
        </Button>
      </div>
    </div>
  );
}
