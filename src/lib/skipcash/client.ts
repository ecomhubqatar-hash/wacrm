// SkipCash, the Qatari payment gateway. Server-only.
//
// A payment is created with a signed request, the client pays on SkipCash's
// own page, and we read the payment back from SkipCash before believing it.
// No card details ever reach this app.

import { createHmac, timingSafeEqual } from 'node:crypto'

const BASE_URL = {
  live: 'https://api.skipcash.app',
  test: 'https://skipcashtest.azurewebsites.net',
}
const TIMEOUT_MS = 8_000

/** SkipCash's statusId for a payment that went through. */
const PAID = 2

export interface SkipCashConfig {
  mode: 'live' | 'test'
  clientId: string
  keyId: string
  keySecret: string
  webhookKey: string
}

/** Null until every key is set: then there is no card payment at all. */
export function skipCashConfig(): SkipCashConfig | null {
  const env = (name: string) => process.env[name]?.trim() ?? ''
  const mode = env('SKIPCASH_MODE')
  const clientId = env('SKIPCASH_CLIENT_ID')
  const keyId = env('SKIPCASH_KEY_ID')
  const keySecret = env('SKIPCASH_KEY_SECRET')
  const webhookKey = env('SKIPCASH_WEBHOOK_KEY')
  if (mode !== 'live' && mode !== 'test') return null
  if (!clientId || !keyId || !keySecret || !webhookKey) return null
  return { mode, clientId, keyId, keySecret, webhookKey }
}

type Fields = Record<string, unknown>

/** The fields SkipCash signs, in its order. Empty ones are left out. */
const PAYMENT_FIELDS = [
  'Uid', 'KeyId', 'Amount', 'FirstName', 'LastName', 'Phone', 'Email', 'Street',
  'City', 'State', 'Country', 'PostalCode', 'TransactionId', 'Custom1',
]
const WEBHOOK_FIELDS = ['PaymentId', 'Amount', 'StatusId', 'TransactionId', 'Custom1', 'VisaId']

function sign(order: string[], fields: Fields, secret: string): string {
  const text = order
    .filter((name) => fields[name] !== undefined && fields[name] !== null && fields[name] !== '')
    .map((name) => `${name}=${String(fields[name])}`)
    .join(',')
  return createHmac('sha256', secret).update(text).digest('base64')
}

/** Whether a message about a payment was signed with our webhook key. */
export function isSignedBySkipCash(
  body: Fields,
  signature: string | null,
  webhookKey: string,
): boolean {
  if (!signature) return false
  const given = Buffer.from(signature.trim())
  // "100.00" sent as a number reaches us as 100, but was signed as 100.00.
  const amounts =
    typeof body.Amount === 'number' ? [body.Amount, body.Amount.toFixed(2)] : [body.Amount]
  return amounts.some((Amount) => {
    const expected = Buffer.from(sign(WEBHOOK_FIELDS, { ...body, Amount }, webhookKey))
    return expected.length === given.length && timingSafeEqual(expected, given)
  })
}

async function call(config: SkipCashConfig, path: string, init: RequestInit): Promise<Fields> {
  const res = await fetch(`${BASE_URL[config.mode]}/api/v1/payments${path}`, {
    ...init,
    cache: 'no-store',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  const body = (await res.json().catch(() => null)) as Fields | null
  const result = body?.resultObj as Fields | null | undefined
  if (!res.ok || !body || body.hasError || body.hasValidationError || !result) {
    // The reason only: the rest of the answer can hold the client's details.
    throw new Error(`SkipCash answered ${res.status}: ${String(body?.errorMessage ?? 'no reason')}`)
  }
  return result
}

export interface NewPayment {
  id: string
  amount: number
  name: string
  email: string
  phone: string
  returnUrl: string
  webhookUrl: string
}

/** Creates a payment and returns the page the client pays on. */
export async function createPayment(
  config: SkipCashConfig,
  payment: NewPayment,
): Promise<{ gatewayId: string; payUrl: string }> {
  const [firstName, lastName] = splitName(payment.name)
  const body = {
    Uid: crypto.randomUUID(),
    KeyId: config.keyId,
    Amount: payment.amount.toFixed(2),
    FirstName: firstName,
    LastName: lastName,
    Phone: payment.phone,
    Email: payment.email,
    TransactionId: payment.id,
    ReturnUrl: payment.returnUrl,
    WebhookUrl: payment.webhookUrl,
  }
  const result = await call(config, '', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: sign(PAYMENT_FIELDS, body, config.keySecret),
    },
    body: JSON.stringify(body),
  })
  const { id, payUrl } = result
  if (typeof id !== 'string' || typeof payUrl !== 'string' || !payUrl.startsWith('https://')) {
    throw new Error('SkipCash gave no payment page')
  }
  return { gatewayId: id, payUrl }
}

/** Whether SkipCash itself says exactly this payment was paid. */
export async function isPaid(
  config: SkipCashConfig,
  payment: { id: string; gatewayId: string; amount: number },
): Promise<boolean> {
  const result = await call(config, `/${encodeURIComponent(payment.gatewayId)}`, {
    headers: { Authorization: config.clientId },
  })
  if (Number(result.statusId) !== PAID) return false
  const same =
    result.id === payment.gatewayId &&
    result.transactionId === payment.id &&
    Math.round(Number(result.amount) * 100) === Math.round(payment.amount * 100) &&
    (result.currency ?? 'QAR') === 'QAR'
  if (!same) throw new Error(`SkipCash payment ${payment.gatewayId} doesn't match ours`)
  return true
}

/** SkipCash wants two names of up to 60 characters, without symbols. */
export function splitName(name: string): [string, string] {
  const words = name
    .replace(/[^\p{L}\p{M}\p{N} .'-]/gu, ' ')
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word))
  const first = (words[0] ?? 'Client').slice(0, 60)
  return [first, words.slice(1).join(' ').slice(0, 60).trim() || first]
}

/** +97455123456, or null. Eight digits alone are a Qatari number. */
export function parsePhone(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const phone = value.replace(/[\s().-]/g, '').replace(/^00/, '+')
  if (/^\d{8}$/.test(phone)) return `+974${phone}`
  if (/^974\d{8}$/.test(phone)) return `+${phone}`
  return /^\+[1-9]\d{7,13}$/.test(phone) ? phone : null
}
