"use client";

/**
 * The account's own templates, team, contact fields and broadcast lists,
 * for the pickers in the bot builder. RLS keeps each account to its own.
 */

import { useEffect, useState } from "react";

import { fetchBroadcastLists } from "@/lib/broadcast-lists/store";
import { createClient } from "@/lib/supabase/client";
import type { BroadcastList } from "@/types";

export interface TemplateOption {
  name: string;
  language: string | null;
  body_text: string | null;
}

export function useApprovedTemplates(): TemplateOption[] | null {
  const [rows, setRows] = useState<TemplateOption[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("message_templates")
      .select("name, language, body_text")
      .eq("status", "APPROVED")
      .order("name")
      .then(({ data }) => {
        if (!cancelled) setRows((data as TemplateOption[] | null) ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return rows;
}

export interface MemberOption {
  user_id: string;
  full_name: string | null;
  email: string | null;
  account_role: string;
}

export function useMembers(): MemberOption[] {
  const [rows, setRows] = useState<MemberOption[]>([]);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/account/members", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { members?: MemberOption[] } | null) => {
        if (!cancelled && json?.members) {
          setRows(json.members.filter((m) => m.account_role !== "viewer"));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  return rows;
}

export function useCustomFields(): Array<{ id: string; field_name: string }> {
  const [rows, setRows] = useState<Array<{ id: string; field_name: string }>>([]);
  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("custom_fields")
      .select("id, field_name")
      .order("field_name")
      .then(({ data }) => {
        if (!cancelled) setRows((data as Array<{ id: string; field_name: string }> | null) ?? []);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return rows;
}

/** Null while loading. */
export function useBroadcastLists(): BroadcastList[] | null {
  const [rows, setRows] = useState<BroadcastList[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchBroadcastLists(createClient())
      .catch(() => [])
      .then((lists) => {
        if (!cancelled) setRows(lists);
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return rows;
}
