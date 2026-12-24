"use client";

import { Plus, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  MAX_AFTER,
  MAX_PLANS,
  MAX_STEPS,
  type AlertAudience,
  type AlertContact,
  type AlertPlan,
} from "@/lib/ai-rules/types";
import { PersonSelect } from "./person-select";
import type { ReadyInfo } from "./rules-page";

type Unit = "minutes" | "hours";

/** A step while it is being typed. */
interface StepDraft {
  id: string;
  amount: string;
  unit: Unit;
  to: string;
}
export type PlanDraft = Omit<AlertPlan, "steps"> & { steps: StepDraft[] };

/** The order in which a chat's plan is looked for. */
const ORDER: AlertAudience[] = ["tag", "new", "all"];
const inOrder = (plans: PlanDraft[]) =>
  [...plans].sort((a, b) => ORDER.indexOf(a.audience) - ORDER.indexOf(b.audience));

const newId = () => crypto.randomUUID().slice(0, 8);

const minutesOf = ({ amount, unit }: StepDraft) =>
  /^\d+$/.test(amount) ? Number(amount) * (unit === "hours" ? 60 : 1) : 0;
const stepIsValid = (step: StepDraft) => {
  const minutes = minutesOf(step);
  return minutes >= 1 && minutes <= MAX_AFTER;
};

const stepDraft = (id: string, after: number, to: string): StepDraft => {
  const unit: Unit = after % 60 === 0 ? "hours" : "minutes";
  return { id, amount: String(unit === "hours" ? after / 60 : after), unit, to };
};

export const toDrafts = (plans: AlertPlan[]): PlanDraft[] =>
  inOrder(plans.map((p) => ({ ...p, steps: p.steps.map((s) => stepDraft(s.id, s.after, s.to)) })));

export const plansAreValid = (plans: PlanDraft[]) =>
  plans.length > 0 && plans.every((p) => p.steps.length > 0 && p.steps.every(stepIsValid));

export const fromDrafts = (plans: PlanDraft[]): AlertPlan[] =>
  plans.map((p) => ({
    ...p,
    steps: p.steps.map((step) => ({ id: step.id, after: minutesOf(step), to: step.to })),
  }));

export function AlertPlans({
  info,
  plans,
  onChange,
  onContactAdded,
}: {
  info: ReadyInfo;
  plans: PlanDraft[];
  onChange: (plans: PlanDraft[]) => void;
  onContactAdded: (contact: AlertContact) => void;
}) {
  const t = useTranslations("AiRules.alerts");
  const canEdit = info.can_edit;
  const freeTags = info.tags.filter((tag) => !plans.some((p) => p.tag_id === tag.id));
  const has = (audience: AlertAudience) => plans.some((p) => p.audience === audience);

  const replace = (plan: PlanDraft) => onChange(plans.map((p) => (p.id === plan.id ? plan : p)));
  const add = (audience: AlertAudience) =>
    onChange(
      inOrder([
        ...plans,
        {
          id: newId(),
          audience,
          tag_id: audience === "tag" ? freeTags[0].id : null,
          steps: [stepDraft(newId(), 60, "assigned"), stepDraft(newId(), 120, "manager")],
        },
      ]),
    );

  const addable = ORDER.filter((audience) =>
    audience === "tag" ? freeTags.length > 0 : !has(audience),
  );

  return (
    <div className="space-y-4">
      {plans.map((plan) => (
        <PlanCard
          key={plan.id}
          info={info}
          plan={plan}
          alone={plans.length === 1}
          tags={info.tags.filter((tag) => tag.id === plan.tag_id || freeTags.includes(tag))}
          onChange={replace}
          onRemove={() => onChange(plans.filter((p) => p.id !== plan.id))}
          onContactAdded={onContactAdded}
        />
      ))}
      {!has("all") && plans.length > 0 && (
        <p className="text-sm text-muted-foreground">{t("othersSilent")}</p>
      )}
      {canEdit && plans.length < MAX_PLANS && addable.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">{t("addPlan")}</span>
          {addable.map((audience) => (
            <Button
              key={audience}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => add(audience)}
            >
              <Plus className="size-4" />
              {t(`audience.${audience}`)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function PlanCard({
  info,
  plan,
  alone,
  tags,
  onChange,
  onRemove,
  onContactAdded,
}: {
  info: ReadyInfo;
  plan: PlanDraft;
  /** No other plan, so "all other chats" would read oddly. */
  alone: boolean;
  tags: { id: string; name: string }[];
  onChange: (plan: PlanDraft) => void;
  onRemove: () => void;
  onContactAdded: (contact: AlertContact) => void;
}) {
  const t = useTranslations("AiRules.alerts");
  const canEdit = info.can_edit;
  const title = plan.audience === "all" && alone ? t("everyChat") : t(`audience.${plan.audience}`);
  const tagItems = tags.map((tag) => ({ value: tag.id, label: tag.name }));

  const setStep = (id: string, values: Partial<StepDraft>) =>
    onChange({ ...plan, steps: plan.steps.map((s) => (s.id === id ? { ...s, ...values } : s)) });
  const addStep = () => {
    const last = plan.steps.at(-1);
    const after = Math.min((last ? minutesOf(last) : 0) + 60, MAX_AFTER);
    onChange({ ...plan, steps: [...plan.steps, stepDraft(newId(), after, "owner")] });
  };

  return (
    <section className="rounded-lg border border-border" aria-label={title}>
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        <h3 className="min-w-0 text-sm font-medium text-foreground">{title}</h3>
        {plan.audience === "tag" && (
          <Select
            items={tagItems}
            value={plan.tag_id}
            onValueChange={(tag_id) => onChange({ ...plan, tag_id: tag_id as string })}
            disabled={!canEdit}
          >
            <SelectTrigger className="w-44" aria-label={t("whichTag")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {tagItems.map((tag) => (
                <SelectItem key={tag.value} value={tag.value}>
                  {tag.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        </div>
        {canEdit && !alone && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("removePlanLabel", { name: title })}
            onClick={onRemove}
          >
            {t("removePlan")}
          </Button>
        )}
      </div>
      <ol className="divide-y divide-border">
        {plan.steps.map((step, index) => {
          const number = index + 1;
          const count = Number(step.amount) || 0;
          const units = (["minutes", "hours"] as const).map((value) => ({
            value,
            label: t(`unit.${value}`, { count }),
          }));
          return (
            <li key={step.id} className="flex items-start gap-2 px-4 py-3 text-sm">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <span>{t("after")}</span>
                <Input
                  type="number"
                  min={1}
                  className="w-20"
                  value={step.amount}
                  onChange={(e) => setStep(step.id, { amount: e.target.value })}
                  aria-label={t("timeLabel", { number })}
                  aria-invalid={!stepIsValid(step)}
                  disabled={!canEdit}
                />
                <Select
                  items={units}
                  value={step.unit}
                  onValueChange={(unit) => setStep(step.id, { unit: unit as Unit })}
                  disabled={!canEdit}
                >
                  <SelectTrigger className="w-28" aria-label={t("unitLabel", { number })}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {units.map((unit) => (
                      <SelectItem key={unit.value} value={unit.value}>
                        {unit.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="flex min-w-0 items-center gap-2">
                  <span>{t("tell")}</span>
                  <PersonSelect
                    info={info}
                    value={step.to}
                    onChange={(to) => setStep(step.id, { to })}
                    label={t("personLabel", { number })}
                    assigned
                    onContactAdded={onContactAdded}
                    disabled={!canEdit}
                  />
                </div>
              </div>
              {canEdit && plan.steps.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("removeStep", { number })}
                  onClick={() =>
                    onChange({ ...plan, steps: plan.steps.filter((s) => s.id !== step.id) })
                  }
                >
                  <X className="size-4" />
                </Button>
              )}
            </li>
          );
        })}
      </ol>
      {canEdit && plan.steps.length < MAX_STEPS && (
        <div className="border-t border-border px-4 py-2.5">
          <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={addStep}>
            <Plus className="size-4" />
            {t("addStep")}
          </Button>
        </div>
      )}
    </section>
  );
}
