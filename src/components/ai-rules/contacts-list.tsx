"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { MAX_CONTACTS, type AlertContact } from "@/lib/ai-rules/types";
import { ContactDialog } from "./contact-dialog";
import { request } from "./request";
import type { ReadyInfo } from "./rules-page";

export function ContactsList({
  info,
  onChange,
}: {
  info: ReadyInfo;
  onChange: (contacts: AlertContact[]) => void;
}) {
  const t = useTranslations("AiRules.contacts");
  const { contacts, can_edit: canEdit } = info;
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  async function run(contact: AlertContact, work: () => Promise<void>) {
    setBusy(contact.id);
    try {
      await work();
    } catch (err) {
      toast.error((err instanceof Error && err.message) || t("failed"));
    } finally {
      setBusy(null);
    }
  }

  const resend = (contact: AlertContact) =>
    run(contact, async () => {
      await request(`/contacts/${contact.id}`, "POST");
      toast.success(t("sent", { email: contact.email }));
    });
  const remove = (contact: AlertContact) =>
    run(contact, async () => {
      await request(`/contacts/${contact.id}`, "DELETE");
      onChange(contacts.filter((c) => c.id !== contact.id));
    });

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t("description")}</p>
      {contacts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
          {t("empty")}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {contacts.map((contact) => (
            <li
              key={contact.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3"
            >
              <div className="min-w-0">
                <p className="truncate font-medium text-foreground">{contact.name}</p>
                <p className="text-sm break-all text-muted-foreground">{contact.email}</p>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {t(`status.${contact.status}`)}
                </p>
              </div>
              {canEdit && contact.status !== "stopped" && (
                <div className="flex gap-2">
                  {contact.status === "pending" && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => void resend(contact)}
                    >
                      {t("resend")}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy !== null}
                    aria-label={t("removeLabel", { name: contact.name })}
                    onClick={() => void remove(contact)}
                  >
                    {t("remove")}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canEdit && contacts.length < MAX_CONTACTS && (
        <Button variant="outline" onClick={() => setAdding(true)}>
          <Plus className="size-4" />
          {t("addTitle")}
        </Button>
      )}
      {adding && (
        <ContactDialog
          onClose={() => setAdding(false)}
          onAdded={(contact) => {
            onChange([...contacts, contact]);
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}
