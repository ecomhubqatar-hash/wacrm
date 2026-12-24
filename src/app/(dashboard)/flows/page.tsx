"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Workflow,
  Plus,
  Trash2,
  Pencil,
  Loader2,
  MessageSquare,
  MoreVertical,
  Repeat,
  Search,
  Zap,
  HelpCircle,
  UserPlus,
  FileText,
  Copy,
  History,
  Clock,
  Bot,
} from "lucide-react";

import { useLocale, useTranslations } from "next-intl";
import { useCan } from "@/hooks/use-can";
import { Button } from "@/components/ui/button";
import { GatedButton } from "@/components/ui/gated-button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import type { FlowTriggerType } from "@/lib/flows/types";
import { recallView, useRememberView } from "@/lib/view-cache";
import { warmFetch } from "@/lib/warm-fetch";

/**
 * Flows list page.
 *
 * Open to every authenticated user. Flows is in soft-GA — the "Beta"
 * chip in the header is the only remaining signal that the surface
 * is new. The previous per-account beta gate was removed in PR #134.
 */

interface FlowRow {
  id: string;
  name: string;
  description: string | null;
  status: "draft" | "active" | "archived";
  trigger_type: FlowTriggerType;
  trigger_config: { keywords?: string[] } | Record<string, unknown>;
  execution_count: number;
  last_executed_at: string | null;
  created_at: string;
  updated_at: string;
}

const STATUS_LABELS = (t: ReturnType<typeof useTranslations>): Record<FlowRow["status"], string> => ({
  draft: t("statusDraft"),
  active: t("statusActive"),
  archived: t("statusArchived"),
});

const STATUS_COLORS: Record<FlowRow["status"], string> = {
  draft: "border-border bg-muted text-muted-foreground",
  active: "border-emerald-600/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  archived: "border-border bg-muted/50 text-muted-foreground",
};

interface TemplateSummary {
  slug: string;
  name: string;
  description: string;
  icon: "MessageSquare" | "HelpCircle" | "UserPlus";
  trigger_type: string;
  node_count: number;
}

const TEMPLATE_ICONS = {
  MessageSquare,
  HelpCircle,
  UserPlus,
  Clock,
  Bot,
} as const;

export default function FlowsPage() {
  const router = useRouter();
  const canCreate = useCan("send-messages");
  const t = useTranslations("Flows.list");
  const tGate = useTranslations("GatedButton");
  const [flows, setFlows] = useState<FlowRow[]>(
    () => recallView<FlowRow[]>("flows") ?? [],
  );
  const [loading, setLoading] = useState(() => !recallView("flows"));
  const [loadFailed, setLoadFailed] = useState(false);
  useRememberView("flows", loading || loadFailed ? undefined : flows);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "draft">("all");
  const q = query.trim().toLowerCase();
  const visible = flows.filter(
    (f) =>
      (statusFilter === "all" || f.status === statusFilter) &&
      (!q || f.name.toLowerCase().includes(q)),
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [creating, setCreating] = useState(false);
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [flowsRes, tmplRes] = await Promise.all([
          fetch("/api/flows"),
          fetch("/api/flows/templates"),
        ]);
        if (!flowsRes.ok) {
          throw new Error(`Failed to load flows: ${flowsRes.status}`);
        }
        const flowsJson = (await flowsRes.json()) as { flows: FlowRow[] };
        if (!cancelled) setFlows(flowsJson.flows ?? []);
        // Templates endpoint is forward-looking — if it 404s on an
        // older deployment, gracefully fall through.
        if (tmplRes.ok) {
          const tmplJson = (await tmplRes.json()) as {
            templates: TemplateSummary[];
          };
          if (!cancelled) setTemplates(tmplJson.templates ?? []);
        }
      } catch (err) {
        if (!cancelled) {
          console.error(err);
          setLoadFailed(true);
          toast.error(t("loadError"));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreate() {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newName.trim(),
          trigger_type: "keyword",
          trigger_config: { keywords: [] },
        }),
      });
      if (!res.ok) throw new Error(`Create failed: ${res.status}`);
      const json = (await res.json()) as { flow: FlowRow };
      setCreateOpen(false);
      setNewName("");
      router.push(`/flows/${json.flow.id}`);
    } catch (err) {
      console.error(err);
      toast.error(t("createError"));
    } finally {
      setCreating(false);
    }
  }

  async function handleUseTemplate(slug: string) {
    setCreating(true);
    try {
      const res = await fetch("/api/flows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ template_slug: slug }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? t("cloneFailedStatus", { status: res.status }));
      }
      const json = (await res.json()) as { flow: FlowRow };
      setCreateOpen(false);
      router.push(`/flows/${json.flow.id}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : t("cloneError");
      toast.error(msg);
    } finally {
      setCreating(false);
    }
  }

  async function handleToggle(flow: FlowRow, on: boolean) {
    const status = on ? "active" : "draft";
    try {
      const res = await fetch(`/api/flows/${flow.id}/activate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as {
          error?: string;
          issues?: Array<{ severity: string; message: string }>;
        };
        const firstError = json.issues?.find((i) => i.severity === "error")?.message;
        throw new Error(firstError ?? json.error ?? t("toggleError"));
      }
      setFlows((prev) => prev.map((f) => (f.id === flow.id ? { ...f, status } : f)));
      toast.success(on ? t("turnedOn", { name: flow.name }) : t("turnedOff", { name: flow.name }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("toggleError"));
    }
  }

  async function handleCopy(flow: FlowRow) {
    try {
      const src = await fetch(`/api/flows/${flow.id}`);
      if (!src.ok) throw new Error();
      const { flow: full, nodes } = (await src.json()) as {
        flow: FlowRow & { entry_node_id: string | null; fallback_policy: Record<string, unknown> };
        nodes: Array<{
          node_key: string;
          node_type: string;
          config: Record<string, unknown>;
          position_x?: number;
          position_y?: number;
        }>;
      };
      const created = await fetch("/api/flows", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: t("copyName", { name: full.name }),
          description: full.description,
          trigger_type: full.trigger_type,
          trigger_config: full.trigger_config,
        }),
      });
      if (!created.ok) throw new Error();
      const { flow: copy } = (await created.json()) as { flow: FlowRow };
      const put = await fetch(`/api/flows/${copy.id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          entry_node_id: full.entry_node_id,
          fallback_policy: full.fallback_policy,
          nodes: nodes.map((n) => ({
            node_key: n.node_key,
            node_type: n.node_type,
            config: n.config,
            position_x: n.position_x,
            position_y: n.position_y,
          })),
        }),
      });
      if (!put.ok) throw new Error();
      setFlows((prev) => [copy, ...prev]);
      toast.success(t("copied", { name: copy.name }));
    } catch {
      toast.error(t("copyError"));
    }
  }

  async function handleDelete(flow: FlowRow) {
    const yes = window.confirm(t("deleteConfirm", { name: flow.name }));
    if (!yes) return;
    try {
      const res = await fetch(`/api/flows/${flow.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(`Delete failed: ${res.status}`);
      setFlows((prev) => prev.filter((f) => f.id !== flow.id));
      toast.success(t("deleteSuccess"));
    } catch (err) {
      console.error(err);
      toast.error(t("deleteError"));
    }
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold text-foreground">{t("title")}</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("description")}
          </p>
        </div>
        <GatedButton
          canAct={canCreate}
          gateReason={tGate("reasons.createFlows")}
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="h-4 w-4" />
          {t("newFlow")}
        </GatedButton>
      </header>

      {flows.length === 0 ? (
        <EmptyState
          onCreate={() => setCreateOpen(true)}
          canCreate={canCreate}
          t={t}
        />
      ) : (
        <>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("searchPlaceholder")}
              aria-label={t("searchPlaceholder")}
              className="h-10 bg-card pl-9"
            />
          </div>
          <div className="flex gap-1">
            {(["all", "active", "draft"] as const).map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={statusFilter === s}
                onClick={() => setStatusFilter(s)}
                className={cn(
                  "h-9 rounded-lg px-3 text-sm transition-colors",
                  statusFilter === s
                    ? "bg-primary-soft font-medium text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {s === "all" ? t("filterAll") : STATUS_LABELS(t)[s]}
              </button>
            ))}
          </div>
        </div>
        <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
          {visible.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              {t("noMatch")}
            </p>
          )}
          {visible.map((flow) => (
            <FlowCard
              key={flow.id}
              flow={flow}
              onIntent={() => {
                router.prefetch(`/flows/${flow.id}`);
                warmFetch(`/api/flows/${flow.id}`);
              }}
              onEdit={() => router.push(`/flows/${flow.id}`)}
              onDelete={() => handleDelete(flow)}
              onToggle={(on) => handleToggle(flow, on)}
              onCopy={() => handleCopy(flow)}
              onLogs={() => router.push(`/flows/${flow.id}/runs`)}
              canEdit={canCreate}
              t={t}
            />
          ))}
        </div>
        </>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        {/* `sm:max-w-4xl` not `max-w-4xl` — shadcn's DialogContent has
            `sm:max-w-sm` baked into its default classes. Without the
            sm: prefix our override applies at base only and the
            sm-scoped 384px wins at every real desktop breakpoint. */}
        <DialogContent className="sm:max-w-4xl bg-popover text-popover-foreground">
          <DialogHeader>
            <DialogTitle>{t("createTitle")}</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {t("createDesc")}
            </DialogDescription>
          </DialogHeader>

          {templates.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                {t("startTemplate")}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {templates.map((template) => {
                  const Icon = TEMPLATE_ICONS[template.icon] ?? FileText;
                  return (
                    <button
                      key={template.slug}
                      type="button"
                      onClick={() => handleUseTemplate(template.slug)}
                      disabled={creating}
                      className="flex flex-col gap-2.5 rounded-lg border border-border bg-background p-4 text-left transition-colors hover:border-primary/40 hover:bg-muted disabled:opacity-50"
                    >
                      <Icon className="h-5 w-5 text-primary" />
                      <span className="text-sm font-semibold text-popover-foreground">
                        {template.name}
                      </span>
                      <span className="text-xs leading-relaxed text-muted-foreground">
                        {template.description}
                      </span>
                      <span className="mt-auto border-t border-border pt-2 text-[11px] text-muted-foreground">
                        {t("nodeCount", { count: template.node_count })}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2 border-t border-border pt-4">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">
              {t("startBlank")}
            </p>
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t("placeholderName")}
              className="bg-muted"
              onKeyDown={(e) => {
                if (e.key === "Enter") handleCreate();
              }}
            />
          </div>

          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => setCreateOpen(false)}
              disabled={creating}
            >
              {t("cancel")}
            </Button>
            <Button onClick={handleCreate} disabled={!newName.trim() || creating}>
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              {t("createBlank")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EmptyState({
  onCreate,
  canCreate,
  t,
}: {
  onCreate: () => void;
  canCreate: boolean;
  t: ReturnType<typeof useTranslations>;
}) {
  const tGate = useTranslations("GatedButton");
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-card/50 px-6 py-16 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-muted">
        <Workflow className="h-6 w-6 text-muted-foreground" />
      </div>
      <h2 className="mt-4 text-base font-medium text-foreground">
        {t("emptyTitle")}
      </h2>
      <p className="mt-1 max-w-md text-sm text-muted-foreground">
        {t("emptyDesc")}
      </p>
      <GatedButton
        canAct={canCreate}
        gateReason={tGate("reasons.createFlows")}
        onClick={onCreate}
        className="mt-5"
      >
        <Plus className="h-4 w-4" />
        {t("createFirst")}
      </GatedButton>
    </div>
  );
}

function FlowCard({
  flow,
  onIntent,
  onEdit,
  onDelete,
  onToggle,
  onCopy,
  onLogs,
  canEdit,
  t,
}: {
  flow: FlowRow;
  /** The pointer reached the row: get the builder ready. */
  onIntent: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onToggle: (on: boolean) => void;
  onCopy: () => void;
  onLogs: () => void;
  canEdit: boolean;
  t: ReturnType<typeof useTranslations>;
}) {
  const locale = useLocale();
  return (
    <div className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-muted/40">
      <button
        type="button"
        onClick={onEdit}
        onPointerEnter={onIntent}
        onFocus={onIntent}
        className="min-w-0 flex-1 rounded text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="flex items-center gap-2.5">
          <span className="truncate text-[15px] font-medium text-foreground">{flow.name}</span>
          <Badge
            variant="outline"
            className={cn("shrink-0 gap-1.5 text-xs", STATUS_COLORS[flow.status])}
          >
            <span className="size-1.5 rounded-full bg-current" aria-hidden />
            {STATUS_LABELS(t)[flow.status]}
          </Badge>
        </span>
        <span className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Zap className="size-3.5 shrink-0" aria-hidden />
            <span className="truncate">{describeTrigger(flow, t)}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Repeat className="size-3.5" aria-hidden />
            {t("runCount", { count: flow.execution_count })}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5" aria-hidden />
            {new Date(flow.updated_at).toLocaleDateString(locale, {
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
          </span>
        </span>
      </button>
      {flow.status !== "archived" && (
        <Switch
          checked={flow.status === "active"}
          disabled={!canEdit}
          onCheckedChange={(v) => onToggle(!!v)}
          aria-label={t("onOffLabel", { name: flow.name })}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t("moreFor", { name: flow.name })}
          className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <MoreVertical className="size-4.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem onClick={onEdit}>
            <Pencil className="size-4" />
            {t("edit")}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onLogs}>
            <History className="size-4" />
            {t("logs")}
          </DropdownMenuItem>
          {canEdit && (
            <DropdownMenuItem onClick={onCopy}>
              <Copy className="size-4" />
              {t("copy")}
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            <Trash2 className="size-4" />
            {t("delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function describeTrigger(flow: FlowRow, t: ReturnType<typeof useTranslations>): string {
  if (flow.trigger_type === "keyword") {
    const keywords = Array.isArray(flow.trigger_config.keywords)
      ? (flow.trigger_config.keywords as string[])
      : [];
    if (keywords.length === 0) return t("triggerKeywordNone");
    return t("triggerKeyword", { keywords: keywords.join(", ") });
  }
  if (flow.trigger_type === "first_inbound_message") {
    return t("triggerFirstInbound");
  }
  if (flow.trigger_type === "first_daily_message") return t("triggerFirstDaily");
  if (flow.trigger_type === "conversation_reopened") return t("triggerReopened");
  if (flow.trigger_type === "no_keyword_match") return t("triggerNoKeyword");
  return t("triggerManual");
}
