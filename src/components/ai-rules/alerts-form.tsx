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
import { DEFAULT_SETTINGS, type AlertContact, type AlertSettings } from "@/lib/ai-rules/types";
import { AlertPlans, fromDrafts, plansAreValid, toDrafts } from "./alert-plans";
import type { ReadyInfo } from "./rules-page";

const toClock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const fromClock = (clock: string) => {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
};

const TIME_ZONES = [
  "Asia/Qatar",
  "Asia/Riyadh",
  "Asia/Dubai",
  "Asia/Bahrain",
  "Asia/Kuwait",
  "Asia/Muscat",
];

export function AlertsForm({
  info,
  onSave,
  onContactAdded,
}: {
  info: ReadyInfo;
  onSave: (settings: AlertSettings) => Promise<boolean>;
  onContactAdded: (contact: AlertContact) => void;
}) {
  const t = useTranslations("AiRules.alerts");
  const locale = useLocale();
  const { settings, can_edit: canEdit } = info;
  const [form, setForm] = useState(settings);
  const [plans, setPlans] = useState(() =>
    toDrafts(settings.plans.length ? settings.plans : DEFAULT_SETTINGS.plans),
  );
  const [saving, setSaving] = useState(false);

  const set = (values: Partial<AlertSettings>) => setForm({ ...form, ...values });
  const noDays = form.hours_only && form.work_days.length === 0;
  const valid = plansAreValid(plans) && !noDays;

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
    await onSave({ ...form, plans: fromDrafts(plans) });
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
      <fieldset disabled={!canEdit} className="min-w-0 divide-y divide-border">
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
            <div className="space-y-4 p-4">
              <p className="text-sm text-muted-foreground">{t("who")}</p>
              <AlertPlans
                info={info}
                plans={plans}
                onChange={setPlans}
                onContactAdded={onContactAdded}
              />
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
