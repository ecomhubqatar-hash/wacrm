"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { AlertSettings } from "@/lib/ai-rules/types";

const toClock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const fromClock = (clock: string) => {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
};
const isMinutes = (text: string) => /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 1440;

const TIME_ZONES = [
  "Asia/Qatar",
  "Asia/Riyadh",
  "Asia/Dubai",
  "Asia/Bahrain",
  "Asia/Kuwait",
  "Asia/Muscat",
];

export function AlertsForm({
  settings,
  canEdit,
  onSave,
}: {
  settings: AlertSettings;
  canEdit: boolean;
  onSave: (settings: AlertSettings) => Promise<boolean>;
}) {
  const t = useTranslations("AiRules.alerts");
  const locale = useLocale();
  const [form, setForm] = useState(settings);
  const [wait, setWait] = useState(String(settings.no_reply_minutes));
  const [managerOn, setManagerOn] = useState(settings.manager_after_minutes !== null);
  const [managerWait, setManagerWait] = useState(String(settings.manager_after_minutes ?? 10));
  const [saving, setSaving] = useState(false);

  const set = (values: Partial<AlertSettings>) => setForm({ ...form, ...values });
  const noDays = form.hours_only && form.work_days.length === 0;
  const valid = isMinutes(wait) && (!managerOn || isMinutes(managerWait)) && !noDays;

  const days = Array.from({ length: 7 }, (_, day) => ({
    day,
    // 4 January 2026 was a Sunday.
    label: new Date(Date.UTC(2026, 0, 4 + day)).toLocaleDateString(locale, {
      weekday: "short",
      timeZone: "UTC",
    }),
  }));
  // The browser's own zone and the saved one, for workspaces elsewhere.
  const zones = [
    ...new Set([...TIME_ZONES, Intl.DateTimeFormat().resolvedOptions().timeZone, form.timezone]),
  ].map((zone) => ({ value: zone, label: zone.replace(/_/g, " ") }));

  async function save() {
    setSaving(true);
    await onSave({
      ...form,
      no_reply_minutes: Number(wait),
      manager_after_minutes: managerOn ? Number(managerWait) : null,
    });
    setSaving(false);
  }

  return (
    <form
      className="rounded-lg border border-border bg-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) void save();
      }}
    >
      <fieldset disabled={!canEdit} className="divide-y divide-border">
        <div className="flex items-start justify-between gap-4 p-4">
          <div>
            <Label htmlFor="alerts-on" className="font-medium">
              {t("on")}
            </Label>
            <p className="mt-1 text-sm text-muted-foreground">{t("onHint")}</p>
          </div>
          <Switch
            id="alerts-on"
            checked={form.no_reply_on}
            onCheckedChange={(no_reply_on) => set({ no_reply_on })}
            disabled={!canEdit}
          />
        </div>

        {form.no_reply_on && (
          <>
            <div className="space-y-4 p-4 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="alerts-wait">{t("firstBefore")}</label>
                <Input
                  id="alerts-wait"
                  type="number"
                  min={1}
                  max={1440}
                  className="w-20"
                  value={wait}
                  onChange={(e) => setWait(e.target.value)}
                  aria-invalid={!isMinutes(wait)}
                />
                <span>{t("firstAfter")}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Checkbox
                  id="alerts-manager"
                  checked={managerOn}
                  onCheckedChange={setManagerOn}
                  disabled={!canEdit}
                />
                <label htmlFor="alerts-manager">{t("secondBefore")}</label>
                <Input
                  type="number"
                  min={1}
                  max={1440}
                  className="w-20"
                  value={managerWait}
                  onChange={(e) => setManagerWait(e.target.value)}
                  disabled={!managerOn}
                  aria-label={t("secondLabel")}
                  aria-invalid={managerOn && !isMinutes(managerWait)}
                />
                <span>{t("secondAfter")}</span>
              </div>
              <p className="text-muted-foreground">{t("who")}</p>
            </div>

            <div className="space-y-4 p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <Label htmlFor="alerts-hours" className="font-medium">
                    {t("hours")}
                  </Label>
                  <p className="mt-1 text-sm text-muted-foreground">{t("hoursHint")}</p>
                </div>
                <Switch
                  id="alerts-hours"
                  checked={form.hours_only}
                  onCheckedChange={(hours_only) => set({ hours_only })}
                  disabled={!canEdit}
                />
              </div>
              {form.hours_only && (
                <>
                  <div className="flex flex-wrap gap-x-5 gap-y-2" role="group" aria-label={t("days")}>
                    {days.map(({ day, label }) => (
                      <label key={day} className="flex cursor-pointer items-center gap-2 text-sm">
                        <Checkbox
                          checked={form.work_days.includes(day)}
                          onCheckedChange={(on) =>
                            set({
                              work_days: on
                                ? [...form.work_days, day].sort()
                                : form.work_days.filter((d) => d !== day),
                            })
                          }
                          disabled={!canEdit}
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                  {noDays && <p className="text-sm text-destructive">{t("pickDay")}</p>}
                  <div className="flex flex-wrap items-start gap-4">
                    {(["work_start", "work_end"] as const).map((key) => (
                      <div key={key} className="space-y-2">
                        <Label htmlFor={key}>{t(key)}</Label>
                        <Input
                          id={key}
                          type="time"
                          className="w-32"
                          value={toClock(form[key])}
                          onChange={(e) => e.target.value && set({ [key]: fromClock(e.target.value) })}
                        />
                      </div>
                    ))}
                    <div className="space-y-2">
                      <Label htmlFor="alerts-zone">{t("timezone")}</Label>
                      <Select
                        items={zones}
                        value={form.timezone}
                        onValueChange={(timezone) => set({ timezone: timezone as string })}
                        disabled={!canEdit}
                      >
                        <SelectTrigger id="alerts-zone" className="w-48">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {zones.map((z) => (
                            <SelectItem key={z.value} value={z.value}>
                              {z.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </>
              )}
            </div>
          </>
        )}

        {canEdit && (
          <div className="p-4">
            <Button type="submit" disabled={!valid || saving}>
              {saving && <Loader2 className="size-4 animate-spin" />}
              {t("save")}
            </Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}
