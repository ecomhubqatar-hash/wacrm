"use client";

/**
 * Settings forms for the bot-studio blocks (migrations 063 and 068):
 * everything the original flow builder didn't have.
 *
 * Mounted by NodeConfigForm for any node type it doesn't handle itself.
 */

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DATE_FORMATS, formatDateAs } from "@/lib/flows/format";
import { readCoordinates } from "@/lib/flows/location";
import { WEEKDAYS, type Weekday } from "@/lib/inbox/working-hours";
import { cn } from "@/lib/utils";
import { DialCodePicker } from "../dial-code-picker";
import { newCaseId } from "../flow-editor-state";
import type { BuilderNode } from "../shared";
import { useApprovedTemplates, useBroadcastLists, useCustomFields, useMembers } from "./account-data";
import { NextNodeRow, TextRow } from "./fields";

type Patch = (patch: Record<string, unknown>) => void;
type T = ReturnType<typeof useTranslations>;

interface StudioFormProps {
  node: BuilderNode;
  allNodes: BuilderNode[];
  onUpdateConfig: Patch;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");

function Label({ children }: { children: React.ReactNode }) {
  return <label className="mb-1 block text-xs text-muted-foreground">{children}</label>;
}

function Help({ children }: { children: React.ReactNode }) {
  return <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{children}</p>;
}

/** Names a saved choice that isn't among the options: still loading, or deleted. */
function withMissing(options: Array<{ value: string; label: string }>, value: string, label: string) {
  return !value || options.some((o) => o.value === value) ? options : [...options, { value, label }];
}

function PlainSelect({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  placeholder?: string;
}) {
  // Without this the closed picker shows the stored value (an id or a
  // code) instead of its name.
  const label = value ? (options.find((o) => o.value === value)?.label ?? value) : undefined;
  return (
    <Select value={value || null} onValueChange={(v) => onChange(String(v))}>
      <SelectTrigger className="bg-muted">
        <SelectValue placeholder={placeholder}>{label}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Number of {{n}} placeholders in a template body. */
function countPlaceholders(body: string | null): number {
  if (!body) return 0;
  const nums = [...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]));
  return nums.length ? Math.max(...nums) : 0;
}

// ------------------------------------------------------------
// Forms
// ------------------------------------------------------------

function SendTemplateForm({ node, allNodes, onUpdateConfig, t }: StudioFormProps & { t: T }) {
  const cfg = node.config;
  const templates = useApprovedTemplates();
  const name = str(cfg.template_name);
  const params = Array.isArray(cfg.params) ? (cfg.params as string[]) : [];
  const picked = templates?.find((tpl) => tpl.name === name && (!str(cfg.language) || tpl.language === cfg.language));
  const slots = Math.max(countPlaceholders(picked?.body_text ?? null), params.length);

  return (
    <>
      <div>
        <Label>{t("template")}</Label>
        {templates && templates.length > 0 ? (
          <PlainSelect
            value={name ? `${name}|${str(cfg.language)}` : ""}
            onChange={(v) => {
              const [n, lang] = v.split("|");
              const tpl = templates.find((x) => x.name === n && (x.language ?? "") === lang);
              onUpdateConfig({
                template_name: n,
                language: lang || "",
                params: Array.from({ length: countPlaceholders(tpl?.body_text ?? null) }, () => ""),
              });
            }}
            options={withMissing(
              templates.map((tpl) => ({
                value: `${tpl.name}|${tpl.language ?? ""}`,
                label: tpl.language ? `${tpl.name} (${tpl.language})` : tpl.name,
              })),
              name ? `${name}|${str(cfg.language)}` : "",
              name,
            )}
            placeholder={t("pickTemplate")}
          />
        ) : (
          <Input
            value={name}
            onChange={(e) => onUpdateConfig({ template_name: e.target.value.trim() })}
            placeholder="order_update"
            className="bg-muted font-mono text-xs"
          />
        )}
        <Help>{templates && templates.length === 0 ? t("noApprovedTemplates") : t("templateHelp")}</Help>
      </div>
      {picked?.body_text && (
        <p className="rounded-md border border-border bg-muted/40 p-2 text-xs whitespace-pre-wrap text-muted-foreground">
          {picked.body_text}
        </p>
      )}
      {Array.from({ length: slots }, (_, i) => (
        <TextRow
          key={i}
          label={t("templateVariable", { n: i + 1 })}
          value={params[i] ?? ""}
          onChange={(v) => {
            const next = Array.from({ length: slots }, (_, j) => params[j] ?? "");
            next[i] = v;
            onUpdateConfig({ params: next });
          }}
        />
      ))}
      {slots > 0 && <Help>{t.raw("variablesHelp")}</Help>}
      <NextNodeRow
        value={str(cfg.next_node_key)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ next_node_key: v })}
        label={t("thenGoTo")}
      />
    </>
  );
}

function AiReplyForm({ node, allNodes, onUpdateConfig, t }: StudioFormProps & { t: T }) {
  const cfg = node.config;
  return (
    <>
      <p className="text-xs text-muted-foreground">{t("aiHelp")}</p>
      <TextRow
        label={t("aiInstructions")}
        value={str(cfg.instructions)}
        onChange={(v) => onUpdateConfig({ instructions: v })}
        rows={3}
      />
      <NextNodeRow
        value={str(cfg.next_node_key)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ next_node_key: v })}
        label={t("afterAiReplied")}
      />
      <NextNodeRow
        value={str(cfg.handoff_next)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ handoff_next: v })}
        label={t("whenAiCantAnswer")}
      />
      <Help>{t("aiCantAnswerHelp")}</Help>
    </>
  );
}

function DelayForm({ node, allNodes, onUpdateConfig, t }: StudioFormProps & { t: T }) {
  const cfg = node.config;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label>{t("waitFor")}</Label>
          <Input
            type="number"
            min={1}
            value={String(cfg.amount ?? "")}
            onChange={(e) => onUpdateConfig({ amount: Number(e.target.value) })}
            className="bg-muted"
          />
        </div>
        <div>
          <Label>{t("unit")}</Label>
          <PlainSelect
            value={str(cfg.unit) || "hours"}
            onChange={(v) => onUpdateConfig({ unit: v })}
            options={[
              { value: "minutes", label: t("minutes") },
              { value: "hours", label: t("hours") },
              { value: "days", label: t("days") },
            ]}
          />
        </div>
      </div>
      <Help>{t("waitHelp")}</Help>
      <NextNodeRow
        value={str(cfg.next_node_key)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ next_node_key: v })}
        label={t("afterWaiting")}
      />
    </>
  );
}

const COMMON_TIMEZONES = [
  "Asia/Qatar",
  "Asia/Dubai",
  "Asia/Riyadh",
  "Asia/Kuwait",
  "Asia/Bahrain",
  "Asia/Muscat",
  "Asia/Kolkata",
  "Europe/London",
  "UTC",
];

function TimezonePicker({ value, onChange, t }: { value: string; onChange: (tz: string) => void; t: T }) {
  const tz = value || COMMON_TIMEZONES[0];
  return (
    <div>
      <Label>{t("timezone")}</Label>
      <PlainSelect
        value={tz}
        onChange={onChange}
        options={(COMMON_TIMEZONES.includes(tz) ? COMMON_TIMEZONES : [tz, ...COMMON_TIMEZONES]).map((z) => ({
          value: z,
          label: z,
        }))}
      />
    </div>
  );
}

function BusinessHoursForm({ node, allNodes, onUpdateConfig, t }: StudioFormProps & { t: T }) {
  const cfg = node.config;
  const days = (cfg.days ?? {}) as Partial<Record<Weekday, { open: string; close: string } | null>>;
  const setDay = (d: Weekday, v: { open: string; close: string } | null) =>
    onUpdateConfig({ days: { ...days, [d]: v } });

  return (
    <>
      <TimezonePicker value={str(cfg.timezone)} onChange={(v) => onUpdateConfig({ timezone: v })} t={t} />
      <div className="flex flex-col gap-1.5">
        <Label>{t("openingHours")}</Label>
        {WEEKDAYS.map((d) => {
          const day = days[d] ?? null;
          return (
            <div key={d} className="grid grid-cols-[3.5rem_auto_1fr_1fr] items-center gap-2 text-xs">
              <span className="text-foreground">{t(`day_${d}`)}</span>
              <input
                type="checkbox"
                checked={!!day}
                onChange={(e) => setDay(d, e.target.checked ? { open: "09:00", close: "18:00" } : null)}
                aria-label={t("openOn", { day: t(`day_${d}`) })}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              {day ? (
                <>
                  <Input
                    type="time"
                    value={day.open}
                    onChange={(e) => setDay(d, { ...day, open: e.target.value })}
                    className="h-8 bg-muted text-xs"
                  />
                  <Input
                    type="time"
                    value={day.close}
                    onChange={(e) => setDay(d, { ...day, close: e.target.value })}
                    className="h-8 bg-muted text-xs"
                  />
                </>
              ) : (
                <span className="col-span-2 text-muted-foreground">{t("closedAllDay")}</span>
              )}
            </div>
          );
        })}
        <Help>{t("hoursHelp")}</Help>
      </div>
      <NextNodeRow
        value={str(cfg.open_next)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ open_next: v })}
        label={t("whenOpen")}
      />
      <NextNodeRow
        value={str(cfg.closed_next)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ closed_next: v })}
        label={t("whenClosed")}
      />
    </>
  );
}

interface SwitchCase {
  id: string;
  value: string;
  next_node_key: string;
}

function SwitchForm({ node, allNodes, onUpdateConfig, t }: StudioFormProps & { t: T }) {
  const cfg = node.config;
  const cases = (Array.isArray(cfg.cases) ? cfg.cases : []) as SwitchCase[];
  const subject = str(cfg.subject) || "last_reply";
  const updateCase = (id: string, patch: Partial<SwitchCase>) =>
    onUpdateConfig({ cases: cases.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  return (
    <>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div>
          <Label>{t("checkWhat")}</Label>
          <PlainSelect
            value={subject}
            onChange={(v) => onUpdateConfig({ subject: v, subject_key: "" })}
            options={[
              { value: "last_reply", label: t("subjectLastReply") },
              { value: "var", label: t("subjectSaved") },
              { value: "contact_field", label: t("subjectContactField") },
            ]}
          />
        </div>
        <div>
          <Label>{t("matchHow")}</Label>
          <PlainSelect
            value={str(cfg.operator) || "contains"}
            onChange={(v) => onUpdateConfig({ operator: v })}
            options={[
              { value: "contains", label: t("matchContains") },
              { value: "equals", label: t("matchEquals") },
            ]}
          />
        </div>
      </div>
      {subject === "var" && (
        <TextRow
          label={t("savedAnswerName")}
          value={str(cfg.subject_key)}
          onChange={(v) => onUpdateConfig({ subject_key: v.replace(/[^a-zA-Z0-9_]/g, "") })}
        />
      )}
      {subject === "contact_field" && (
        <div>
          <Label>{t("contactField")}</Label>
          <PlainSelect
            value={str(cfg.subject_key)}
            onChange={(v) => onUpdateConfig({ subject_key: v })}
            options={["name", "email", "phone", "company"].map((f) => ({ value: f, label: t(`field_${f}`) }))}
            placeholder={t("pickField")}
          />
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label>{t("answers")}</Label>
        {cases.map((c) => (
          <div key={c.id} className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <Input
              value={c.value}
              onChange={(e) => updateCase(c.id, { value: e.target.value })}
              placeholder={t("answerPlaceholder")}
              className="bg-muted"
            />
            <NextNodeRowInline
              value={c.next_node_key}
              allNodes={allNodes}
              currentKey={node.node_key}
              onChange={(v) => updateCase(c.id, { next_node_key: v })}
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onUpdateConfig({ cases: cases.filter((x) => x.id !== c.id) })}
              className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
              aria-label={t("removeAnswer")}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() =>
            onUpdateConfig({ cases: [...cases, { id: newCaseId(), value: "", next_node_key: "" }] })
          }
        >
          <Plus className="mr-1 h-3.5 w-3.5" />
          {t("addAnswer")}
        </Button>
        <Help>{t("switchHelp")}</Help>
      </div>
      <NextNodeRow
        value={str(cfg.default_next)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ default_next: v })}
        label={t("anythingElseGoTo")}
      />
    </>
  );
}

/** NodeKeySelect without a label, for table-like rows. */
function NextNodeRowInline(props: {
  value: string;
  allNodes: BuilderNode[];
  currentKey: string;
  onChange: (v: string) => void;
}) {
  const t = useTranslations("Flows.builder.form");
  const options = props.allNodes.filter((n) => n.node_key !== props.currentKey);
  return (
    <PlainSelect
      value={props.value}
      onChange={props.onChange}
      options={options.map((n) => ({ value: n.node_key, label: n.node_key }))}
      placeholder={t("nextNodePlaceholder")}
    />
  );
}

function SetFieldForm({ node, allNodes, onUpdateConfig, t }: StudioFormProps & { t: T }) {
  const cfg = node.config;
  const fields = useCustomFields();
  return (
    <>
      <div>
        <Label>{t("contactField")}</Label>
        <PlainSelect
          value={str(cfg.field)}
          onChange={(v) => onUpdateConfig({ field: v })}
          options={withMissing(
            [
              { value: "name", label: t("field_name") },
              { value: "email", label: t("field_email") },
              { value: "company", label: t("field_company") },
              ...fields.map((f) => ({ value: `custom:${f.id}`, label: f.field_name })),
            ],
            str(cfg.field),
            "…",
          )}
          placeholder={t("pickField")}
        />
      </div>
      <div>
        <TextRow label={t("newValue")} value={str(cfg.value)} onChange={(v) => onUpdateConfig({ value: v })} />
        <Help>
          {t.raw("variablesHelp")} {t("emptyClearsField")}
        </Help>
      </div>
      <NextNodeRow
        value={str(cfg.next_node_key)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ next_node_key: v })}
        label={t("thenGoTo")}
      />
    </>
  );
}

function AssignAgentForm({ node, allNodes, onUpdateConfig, t }: StudioFormProps & { t: T }) {
  const cfg = node.config;
  const members = useMembers();
  const mode = str(cfg.mode) || "round_robin";
  return (
    <>
      <div>
        <Label>{t("assignTo")}</Label>
        <PlainSelect
          value={mode}
          onChange={(v) => onUpdateConfig({ mode: v })}
          options={[
            { value: "round_robin", label: t("assignRoundRobin") },
            { value: "specific", label: t("assignSpecific") },
            { value: "unassign", label: t("assignNobody") },
          ]}
        />
        {mode === "round_robin" && <Help>{t("roundRobinHelp")}</Help>}
      </div>
      {mode === "specific" && (
        <div>
          <Label>{t("teamMember")}</Label>
          <PlainSelect
            value={str(cfg.agent_id)}
            onChange={(v) => onUpdateConfig({ agent_id: v })}
            options={withMissing(
              members.map((m) => ({ value: m.user_id, label: m.full_name || m.email || m.user_id })),
              str(cfg.agent_id),
              "…",
            )}
            placeholder={t("pickTeamMember")}
          />
        </div>
      )}
      <NextNodeRow
        value={str(cfg.next_node_key)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ next_node_key: v })}
        label={t("thenGoTo")}
      />
    </>
  );
}

function CloseConversationForm({ node, allNodes, onUpdateConfig, t }: StudioFormProps & { t: T }) {
  return (
    <>
      <p className="text-xs text-muted-foreground">{t("closeHelp")}</p>
      <NextNodeRow
        value={str(node.config.next_node_key)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ next_node_key: v })}
        label={t("thenGoTo")}
      />
    </>
  );
}

function HttpRequestForm({ node, allNodes, onUpdateConfig, t }: StudioFormProps & { t: T }) {
  const cfg = node.config;
  const method = str(cfg.method) || "POST";
  const headers = (Array.isArray(cfg.headers) ? cfg.headers : []) as Array<{ key: string; value: string }>;
  const save = (Array.isArray(cfg.save) ? cfg.save : []) as Array<{ path: string; var_key: string }>;
  return (
    <>
      <p className="text-xs text-muted-foreground">{t("httpHelp")}</p>
      <div className="grid grid-cols-[6.5rem_1fr] gap-2">
        <PlainSelect
          value={method}
          onChange={(v) => onUpdateConfig({ method: v })}
          options={["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => ({ value: m, label: m }))}
        />
        <Input
          value={str(cfg.url)}
          onChange={(e) => onUpdateConfig({ url: e.target.value })}
          placeholder="https://"
          className="bg-muted font-mono text-xs"
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label>{t("headers")}</Label>
        {headers.map((h, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <Input
              value={h.key}
              onChange={(e) =>
                onUpdateConfig({ headers: headers.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)) })
              }
              placeholder={t("headerName")}
              className="bg-muted font-mono text-xs"
            />
            <Input
              value={h.value}
              onChange={(e) =>
                onUpdateConfig({ headers: headers.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })
              }
              placeholder={t("headerValue")}
              className="bg-muted font-mono text-xs"
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onUpdateConfig({ headers: headers.filter((_, j) => j !== i) })}
              className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => onUpdateConfig({ headers: [...headers, { key: "", value: "" }] })}
        >
          <Plus className="mr-1 h-3.5 w-3.5" />
          {t("addHeader")}
        </Button>
      </div>
      {method !== "GET" && method !== "DELETE" && (
        <div>
          <Label>{t("body")}</Label>
          <Textarea
            value={str(cfg.body)}
            onChange={(e) => onUpdateConfig({ body: e.target.value })}
            rows={4}
            placeholder={'{"phone": "{{contact.phone}}", "answer": "{{vars.answer}}"}'}
            className="bg-muted font-mono text-xs"
          />
          <Help>{t.raw("variablesHelp")}</Help>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label>{t("saveFromReply")}</Label>
        {save.map((s, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <Input
              value={s.path}
              onChange={(e) =>
                onUpdateConfig({ save: save.map((x, j) => (j === i ? { ...x, path: e.target.value } : x)) })
              }
              placeholder="data.status"
              className="bg-muted font-mono text-xs"
            />
            <Input
              value={s.var_key}
              onChange={(e) =>
                onUpdateConfig({
                  save: save.map((x, j) =>
                    j === i ? { ...x, var_key: e.target.value.replace(/[^a-zA-Z0-9_]/g, "") } : x,
                  ),
                })
              }
              placeholder={t("saveAs")}
              className="bg-muted font-mono text-xs"
            />
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onUpdateConfig({ save: save.filter((_, j) => j !== i) })}
              className="text-red-400 hover:bg-red-500/10 hover:text-red-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => onUpdateConfig({ save: [...save, { path: "", var_key: "" }] })}
        >
          <Plus className="mr-1 h-3.5 w-3.5" />
          {t("addSavedValue")}
        </Button>
        <Help>{t.raw("saveFromReplyHelp")}</Help>
      </div>
      <NextNodeRow
        value={str(cfg.next_node_key)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ next_node_key: v })}
        label={t("whenItWorks")}
      />
      <NextNodeRow
        value={str(cfg.failure_next)}
        allNodes={allNodes}
        currentKey={node.node_key}
        onChange={(v) => onUpdateConfig({ failure_next: v })}
        label={t("whenItFails")}
      />
    </>
  );
}

function ThenGoTo({ node, allNodes, onUpdateConfig, t, label }: StudioFormProps & { t: T; label?: string }) {
  return (
    <NextNodeRow
      value={str(node.config.next_node_key)}
      allNodes={allNodes}
      currentKey={node.node_key}
      onChange={(v) => onUpdateConfig({ next_node_key: v })}
      label={label ?? t("thenGoTo")}
    />
  );
}

function SendLocationForm(props: StudioFormProps & { t: T }) {
  const { node, onUpdateConfig, t } = props;
  const cfg = node.config;
  const [paste, setPaste] = useState("");
  const [unread, setUnread] = useState(false);
  return (
    <>
      <div>
        <Label>{t("mapPaste")}</Label>
        <Input
          value={paste}
          onChange={(e) => {
            const text = e.target.value;
            const found = readCoordinates(text);
            setPaste(found ? "" : text);
            setUnread(!found && text.trim() !== "");
            if (found) onUpdateConfig(found);
          }}
          placeholder="25.2854, 51.5310"
          aria-label={t("mapPaste")}
          className="bg-muted"
        />
        <Help>{unread ? t("mapUnread") : t("mapHelp")}</Help>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <TextRow
          label={t("latitude")}
          value={str(cfg.latitude)}
          onChange={(v) => onUpdateConfig({ latitude: v.trim() })}
        />
        <TextRow
          label={t("longitude")}
          value={str(cfg.longitude)}
          onChange={(v) => onUpdateConfig({ longitude: v.trim() })}
        />
      </div>
      <TextRow label={t("placeName")} value={str(cfg.name)} onChange={(v) => onUpdateConfig({ name: v })} />
      <TextRow label={t("placeAddress")} value={str(cfg.address)} onChange={(v) => onUpdateConfig({ address: v })} />
      <ThenGoTo {...props} />
    </>
  );
}

function WaitUntilForm(props: StudioFormProps & { t: T }) {
  const { node, onUpdateConfig, t } = props;
  const cfg = node.config;
  const days = Array.isArray(cfg.days) ? (cfg.days as string[]) : [];
  return (
    <>
      <label>
        <Label>{t("waitUntilTime")}</Label>
        <Input
          type="time"
          value={str(cfg.time)}
          onChange={(e) => onUpdateConfig({ time: e.target.value })}
          className="w-36 bg-muted"
        />
      </label>
      <div role="group" aria-label={t("onDays")}>
        <Label>{t("onDays")}</Label>
        <div className="flex flex-wrap gap-1.5">
          {WEEKDAYS.map((d) => {
            const on = days.includes(d);
            return (
              <button
                key={d}
                type="button"
                aria-pressed={on}
                onClick={() => onUpdateConfig({ days: on ? days.filter((x) => x !== d) : [...days, d] })}
                className={cn(
                  "h-8 rounded-md border px-2.5 text-xs transition-colors",
                  on
                    ? "border-primary bg-primary-soft font-medium text-foreground"
                    : "border-border text-muted-foreground hover:bg-muted",
                )}
              >
                {t(`day_${d}`)}
              </button>
            );
          })}
        </div>
        <Help>{t("onDaysHelp")}</Help>
      </div>
      <TimezonePicker value={str(cfg.timezone)} onChange={(v) => onUpdateConfig({ timezone: v })} t={t} />
      <Help>{t("waitUntilHelp")}</Help>
      <ThenGoTo {...props} label={t("afterWaiting")} />
    </>
  );
}

function AddToListForm(props: StudioFormProps & { t: T }) {
  const { node, onUpdateConfig, t } = props;
  const cfg = node.config;
  const lists = useBroadcastLists();
  return (
    <>
      <div>
        <Label>{t("listAction")}</Label>
        <PlainSelect
          value={str(cfg.mode) || "add"}
          onChange={(v) => onUpdateConfig({ mode: v })}
          options={[
            { value: "add", label: t("listAdd") },
            { value: "remove", label: t("listRemove") },
          ]}
        />
      </div>
      <div>
        <Label>{t("broadcastList")}</Label>
        <PlainSelect
          value={str(cfg.list_id)}
          onChange={(v) => onUpdateConfig({ list_id: v })}
          options={withMissing(
            (lists ?? []).map((l) => ({ value: l.id, label: l.name })),
            str(cfg.list_id),
            lists ? t("deletedList") : "…",
          )}
          placeholder={t("pickList")}
        />
        {lists?.length === 0 && <Help>{t("noLists")}</Help>}
      </div>
      <ThenGoTo {...props} />
    </>
  );
}

function OptOutForm(props: StudioFormProps & { t: T }) {
  const { node, onUpdateConfig, t } = props;
  return (
    <>
      <div>
        <Label>{t("optOutAction")}</Label>
        <PlainSelect
          value={str(node.config.mode) || "stop"}
          onChange={(v) => onUpdateConfig({ mode: v })}
          options={[
            { value: "stop", label: t("optOutStop") },
            { value: "resume", label: t("optOutResume") },
          ]}
        />
        <Help>{t("optOutHelp")}</Help>
      </div>
      <ThenGoTo {...props} />
    </>
  );
}

function SaveAsRow({ node, onUpdateConfig, t }: StudioFormProps & { t: T }) {
  const name = str(node.config.save_as);
  return (
    <div>
      <TextRow
        label={t("saveResultAs")}
        value={name}
        onChange={(v) => onUpdateConfig({ save_as: v.replace(/[^a-zA-Z0-9_]/g, "") })}
      />
      <Help>{t("saveResultHelp", { variable: `{{vars.${name || "date"}}}` })}</Help>
    </div>
  );
}

function FormatDateForm(props: StudioFormProps & { t: T }) {
  const { node, onUpdateConfig, t } = props;
  const cfg = node.config;
  // One fixed example, so the choices don't change while you look at them.
  const example = new Date("2026-12-31T15:30:00Z");
  return (
    <>
      <div>
        <TextRow label={t("dateValue")} value={str(cfg.value)} onChange={(v) => onUpdateConfig({ value: v })} />
        <Help>{t.raw("dateValueHelp")}</Help>
      </div>
      <div>
        <Label>{t("dateFormat")}</Label>
        <PlainSelect
          value={str(cfg.format)}
          onChange={(v) => onUpdateConfig({ format: v })}
          options={DATE_FORMATS.map((f) => ({ value: f, label: formatDateAs(example, f, "Asia/Qatar") }))}
        />
      </div>
      <TimezonePicker value={str(cfg.timezone)} onChange={(v) => onUpdateConfig({ timezone: v })} t={t} />
      <SaveAsRow {...props} />
      <ThenGoTo {...props} />
    </>
  );
}

function FormatPhoneForm(props: StudioFormProps & { t: T }) {
  const { node, onUpdateConfig, t } = props;
  const cfg = node.config;
  return (
    <>
      <div>
        <TextRow label={t("phoneValue")} value={str(cfg.value)} onChange={(v) => onUpdateConfig({ value: v })} />
        <Help>{t.raw("variablesHelp")}</Help>
      </div>
      <DialCodePicker
        label={t("phoneDialCode")}
        value={str(cfg.dial_code)}
        onChange={(v) => onUpdateConfig({ dial_code: v })}
      />
      <div>
        <Label>{t("phoneStyle")}</Label>
        <PlainSelect
          value={str(cfg.style) || "plus"}
          onChange={(v) => onUpdateConfig({ style: v })}
          options={[
            { value: "plus", label: "+97455500101" },
            { value: "digits", label: "97455500101" },
          ]}
        />
      </div>
      <SaveAsRow {...props} />
      <ThenGoTo {...props} />
    </>
  );
}

export function StudioNodeForm(props: StudioFormProps) {
  const t = useTranslations("Flows.builder.studio");
  switch (props.node.node_type) {
    case "send_template":
      return <SendTemplateForm {...props} t={t} />;
    case "ai_reply":
      return <AiReplyForm {...props} t={t} />;
    case "delay":
      return <DelayForm {...props} t={t} />;
    case "business_hours":
      return <BusinessHoursForm {...props} t={t} />;
    case "switch":
      return <SwitchForm {...props} t={t} />;
    case "set_field":
      return <SetFieldForm {...props} t={t} />;
    case "assign_agent":
      return <AssignAgentForm {...props} t={t} />;
    case "close_conversation":
      return <CloseConversationForm {...props} t={t} />;
    case "http_request":
      return <HttpRequestForm {...props} t={t} />;
    case "send_location":
      return <SendLocationForm {...props} t={t} />;
    case "wait_until":
      return <WaitUntilForm {...props} t={t} />;
    case "add_to_list":
      return <AddToListForm {...props} t={t} />;
    case "opt_out":
      return <OptOutForm {...props} t={t} />;
    case "format_date":
      return <FormatDateForm {...props} t={t} />;
    case "format_phone":
      return <FormatPhoneForm {...props} t={t} />;
    default:
      return null;
  }
}
