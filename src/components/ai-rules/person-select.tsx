"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { contactPerson, type AlertContact } from "@/lib/ai-rules/types";
import { ContactDialog } from "./contact-dialog";
import type { ReadyInfo } from "./rules-page";

const ADD = "add";

/** Picks who an alert or a chat goes to. */
export function PersonSelect({
  info,
  value,
  onChange,
  label,
  assigned = false,
  onContactAdded,
  disabled,
}: {
  info: ReadyInfo;
  value: string;
  onChange: (value: string) => void;
  label: string;
  /** Offer whoever has the chat. */
  assigned?: boolean;
  /** Set when an email address outside the team will do. */
  onContactAdded?: (contact: AlertContact) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("AiRules.person");
  const [adding, setAdding] = useState(false);

  const team = [
    ...(assigned ? [{ value: "assigned", label: t("assigned") }] : []),
    { value: "manager", label: t("manager") },
    { value: "owner", label: t("owner") },
    ...info.members.map((m) => ({ value: m.id, label: m.name })),
  ];
  const contacts = onContactAdded
    ? info.contacts.map((c) => ({
        value: contactPerson(c.id),
        label:
          c.status === "confirmed" ? c.name : t(`contact.${c.status}`, { name: c.name }),
      }))
    : [];
  const canAdd = onContactAdded && info.can_edit;

  return (
    <>
      <Select
        items={[...team, ...contacts]}
        value={value}
        onValueChange={(next) => {
          if (next === ADD) setAdding(true);
          else onChange(next as string);
        }}
        disabled={disabled}
      >
        <SelectTrigger className="w-56 max-w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {[...team, ...contacts].map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
          {canAdd && (
            <>
              <SelectSeparator />
              <SelectItem value={ADD}>{t("add")}</SelectItem>
            </>
          )}
        </SelectContent>
      </Select>
      {adding && onContactAdded && (
        <ContactDialog
          onClose={() => setAdding(false)}
          onAdded={(contact) => {
            onContactAdded(contact);
            onChange(contactPerson(contact.id));
            setAdding(false);
          }}
        />
      )}
    </>
  );
}
