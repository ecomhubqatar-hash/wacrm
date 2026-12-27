import { supabaseAdmin } from '@/lib/flows/admin-client'

import { isPaid, type SkipCashConfig } from './client'

export const ONLINE_PAYMENT_COLUMNS = 'id, amount, gateway_id, paid_at, test'

export interface OnlinePayment {
  id: string
  amount: number
  gateway_id: string | null
  paid_at: string | null
  test: boolean
}

/**
 * Asks SkipCash about one of our payments and, when it was paid, opens the
 * client. Safe to call any number of times. Returns whether it is paid.
 */
export async function settle(config: SkipCashConfig, payment: OnlinePayment): Promise<boolean> {
  if (payment.paid_at) return true
  // Test and live keys can't see each other's payments.
  if (!payment.gateway_id || payment.test !== (config.mode === 'test')) return false
  const paid = await isPaid(config, {
    id: payment.id,
    gatewayId: payment.gateway_id,
    amount: Number(payment.amount),
  })
  if (!paid) return false
  const { error } = await supabaseAdmin().rpc('complete_online_payment', { p_id: payment.id })
  if (error) throw new Error(`complete_online_payment: ${error.message}`)
  return true
}

/** The payment SkipCash is talking about, or null when it isn't one of ours. */
export async function findPayment(gatewayId: unknown): Promise<OnlinePayment | null> {
  if (typeof gatewayId !== 'string' || !gatewayId || gatewayId.length > 100) return null
  const { data, error } = await supabaseAdmin()
    .from('online_payments')
    .select(ONLINE_PAYMENT_COLUMNS)
    .eq('gateway_id', gatewayId)
    .maybeSingle()
  if (error) throw new Error(`online_payments: ${error.message}`)
  return data as OnlinePayment | null
}
