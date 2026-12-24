import type { SupabaseClient } from '@supabase/supabase-js'

/** Numbers a workspace may connect when it has no account_plans row. */
export const DEFAULT_INCLUDED_NUMBERS = 1

/** Mirrors the CHECK constraints in migration 065. */
export const MAX_EXTRA_NUMBERS = 1000

export interface NumberPlan {
  included_numbers: number
  paid_extra_numbers: number
  free_extra_numbers: number
}

export const DEFAULT_PLAN: NumberPlan = {
  included_numbers: DEFAULT_INCLUDED_NUMBERS,
  paid_extra_numbers: 0,
  free_extra_numbers: 0,
}

export function numberLimit(plan: NumberPlan | null | undefined): number {
  const p = plan ?? DEFAULT_PLAN
  return p.included_numbers + p.paid_extra_numbers + p.free_extra_numbers
}

/** True for the error raised by the enforce_whatsapp_number_limit trigger. */
export function isNumberLimitError(error: { message?: string } | null | undefined): boolean {
  return !!error?.message?.includes('whatsapp_number_limit_reached')
}

/**
 * The workspace's limit, or null when it can't be read (for example the
 * code was deployed before migration 065 was run). Null means "don't
 * block here": the database trigger is what enforces the limit.
 */
export async function loadNumberLimit(
  db: SupabaseClient,
  accountId: string,
): Promise<number | null> {
  const { data, error } = await db
    .from('account_plans')
    .select('included_numbers, paid_extra_numbers, free_extra_numbers')
    .eq('account_id', accountId)
    .maybeSingle()
  if (error) return null
  return numberLimit(data as NumberPlan | null)
}

/** A whole number from 0 to MAX_EXTRA_NUMBERS, or null if it isn't one. */
export function parseExtraNumbers(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= MAX_EXTRA_NUMBERS
    ? value
    : null
}
