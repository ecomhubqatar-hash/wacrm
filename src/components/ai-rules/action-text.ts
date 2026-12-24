import { useTranslations } from "next-intl";
import type { RuleAction } from "@/lib/ai-rules/types";
import type { ReadyInfo } from "./rules-page";

/** Describes a rule's action in words, with the names of people and tags. */
export function useActionText({ members, tags }: Pick<ReadyInfo, "members" | "tags">) {
  const t = useTranslations("AiRules.action");
  const person = (to: string) =>
    to === "manager" || to === "owner"
      ? t(to)
      : (members.find((m) => m.id === to)?.name ?? t("gone"));
  return (action: RuleAction): string => {
    switch (action.type) {
      case "assign":
        return t("assignTo", { name: person(action.to) });
      case "notify":
        return t("notifyTo", { name: person(action.to) });
      case "tag":
        return t("tagAs", { name: tags.find((tag) => tag.id === action.tag_id)?.name ?? t("gone") });
      case "pause_ai":
        return t("pauseAi");
    }
  };
}
