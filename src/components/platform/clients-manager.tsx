"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Minus, Plus, Search } from "lucide-react";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MAX_EXTRA_NUMBERS } from "@/lib/platform/number-limit";

export function ClientsManager() {
  const t = useTranslations("Clients");
  const locale = useLocale();
  const [clients, setClients] = useState<PlatformClient[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<PlatformClient | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/platform/clients");
      if (!res.ok) throw new Error(String(res.status));
      setClients((await res.json()).clients);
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

  if (!clients) {
    return (
      <div className="flex justify-center p-12">
        <Loader2
          className="size-6 animate-spin text-muted-foreground"
          aria-label={t("loading")}
        />
      </div>
    );
  }

  const totals = [
    { label: t("totalClients"), value: clients.length },
    {
      label: t("totalNumbers"),
      value: clients.reduce((sum, c) => sum + c.numbers_used, 0),
    },
    {
      label: t("totalFree"),
      value: clients.reduce((sum, c) => sum + c.free_extra_numbers, 0),
    },
  ];

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">{t("description")}</p>

      <dl className="grid grid-cols-3 divide-x divide-border rounded-lg border border-border bg-card">
        {totals.map((item) => (
          <div key={item.label} className="px-4 py-3">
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
              <TableHead>{t("joined")}</TableHead>
              <TableHead className="text-right">{t("team")}</TableHead>
              <TableHead className="text-right">{t("numbers")}</TableHead>
              <TableHead className="text-right">{t("paidExtra")}</TableHead>
              <TableHead className="text-right">{t("freeExtra")}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <p className="font-medium text-foreground">{c.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {c.owner_email}
                  </p>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground">
                  {new Date(c.created_at).toLocaleDateString(locale, {
                    dateStyle: "medium",
                  })}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {c.members}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">
                  {t("usedOfLimit", {
                    used: c.numbers_used,
                    limit: c.number_limit,
                  })}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {c.paid_extra_numbers}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {c.free_extra_numbers}
                </TableCell>
                <TableCell className="text-right">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setEditing(c)}
                    aria-label={t("changeFor", { name: c.name })}
                  >
                    {t("change")}
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {visible.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={7}
                  className="py-8 text-center text-muted-foreground"
                >
                  {t("noMatch")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {editing && (
        <EditNumbersDialog
          key={editing.id}
          client={editing}
          onClose={() => setEditing(null)}
          onSaved={(changes) => {
            setClients(
              (list) =>
                list?.map((c) =>
                  c.id === editing.id ? { ...c, ...changes } : c,
                ) ?? null,
            );
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}

function EditNumbersDialog({
  client,
  onClose,
  onSaved,
}: {
  client: PlatformClient;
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
