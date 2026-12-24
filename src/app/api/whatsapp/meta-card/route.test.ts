import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ForbiddenError } from '@/lib/auth/account'

let numbers: Array<{ waba_id: string | null; phone_number_id: string; access_token: string }> = []
const requireRole = vi.fn()

vi.mock('@/lib/auth/account', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth/account')>('@/lib/auth/account')
  return { ...actual, requireRole: (role: string) => requireRole(role) }
})
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (v: string) => `plain:${v}` }))

import { GET } from './route'

const metaFetch = vi.fn()

const NO_CARD = [
  { entity_type: 'PHONE_NUMBER', id: '1', can_send_message: 'AVAILABLE' },
  {
    entity_type: 'WABA',
    id: '2',
    can_send_message: 'BLOCKED',
    errors: [{ error_code: 141006, error_description: 'There is an error with the payment method.' }],
  },
]
const HAS_CARD = [
  { entity_type: 'PHONE_NUMBER', id: '1', can_send_message: 'LIMITED', errors: [{ error_code: 141014 }] },
  { entity_type: 'WABA', id: '2', can_send_message: 'AVAILABLE' },
]

/** What Meta's health check says for each phone number. */
function meta(phones: Record<string, unknown[] | 'error' | 'nothing'>) {
  metaFetch.mockImplementation(async (url: string) => {
    const id = new URL(url).pathname.split('/').pop()!
    const entities = phones[id]
    if (entities === 'error') {
      return Response.json({ error: { message: 'expired', code: 190 } }, { status: 401 })
    }
    return Response.json(entities === 'nothing' ? { id } : { id, health_status: { entities } })
  })
}

beforeEach(() => {
  numbers = []
  metaFetch.mockReset()
  vi.stubGlobal('fetch', metaFetch)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  requireRole.mockResolvedValue({
    userId: 'user-1',
    accountId: 'acct-1',
    supabase: {
      from: () => {
        const b: Record<string, unknown> = {}
        b.select = () => b
        b.eq = () => b
        b.order = async () => ({ data: numbers, error: null })
        return b
      },
    },
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('GET /api/whatsapp/meta-card', () => {
  it('is for admins only', async () => {
    requireRole.mockRejectedValue(new ForbiddenError('no'))
    expect((await GET()).status).toBe(403)
    expect(requireRole).toHaveBeenCalledWith('admin')
  })

  it('does not ask Meta before a number is connected', async () => {
    expect(await (await GET()).json()).toEqual({ state: 'not_connected', waba_id: null })
    expect(metaFetch).not.toHaveBeenCalled()
  })

  it('reports a missing card when Meta flags the payment method', async () => {
    numbers = [{ waba_id: '11', phone_number_id: '501', access_token: 'a' }]
    meta({ 501: NO_CARD })
    expect(await (await GET()).json()).toEqual({ state: 'missing', waba_id: '11' })
    const [url, init] = metaFetch.mock.calls[0]
    expect(url).toContain('/501?fields=health_status')
    expect(init.headers).toEqual({ Authorization: 'Bearer plain:a' })
  })

  it('names the account without a card when another one has it', async () => {
    numbers = [
      { waba_id: '11', phone_number_id: '501', access_token: 'a' },
      { waba_id: '11', phone_number_id: '502', access_token: 'a' },
      { waba_id: '22', phone_number_id: '503', access_token: 'b' },
    ]
    meta({ 501: HAS_CARD, 503: NO_CARD })
    expect(await (await GET()).json()).toEqual({ state: 'missing', waba_id: '22' })
    expect(metaFetch).toHaveBeenCalledTimes(2)
  })

  it('ignores problems that are not about the payment method', async () => {
    numbers = [{ waba_id: '11', phone_number_id: '501', access_token: 'a' }]
    meta({ 501: HAS_CARD })
    expect(await (await GET()).json()).toEqual({ state: 'added', waba_id: '11' })
  })

  it.each(['error', 'nothing'] as const)('never claims a card is added when Meta answers with %s', async (answer) => {
    numbers = [
      { waba_id: '11', phone_number_id: '501', access_token: 'a' },
      { waba_id: '22', phone_number_id: '503', access_token: 'b' },
    ]
    meta({ 501: HAS_CARD, 503: answer })
    expect(await (await GET()).json()).toEqual({ state: 'unknown', waba_id: '22' })
  })
})
