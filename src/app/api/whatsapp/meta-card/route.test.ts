import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ForbiddenError } from '@/lib/auth/account'

let numbers: Array<{ waba_id: string | null; access_token: string }> = []
const requireRole = vi.fn()

vi.mock('@/lib/auth/account', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth/account')>('@/lib/auth/account')
  return { ...actual, requireRole: (role: string) => requireRole(role) }
})
vi.mock('@/lib/whatsapp/encryption', () => ({ decrypt: (v: string) => `plain:${v}` }))

import { GET } from './route'

const metaFetch = vi.fn()

/** What Meta answers for each WhatsApp account. */
function meta(accounts: Record<string, Record<string, unknown> | 'error'>) {
  metaFetch.mockImplementation(async (url: string) => {
    const id = new URL(url).pathname.split('/').pop()!
    const body = accounts[id]
    return body === 'error'
      ? Response.json({ error: { message: 'expired', code: 190 } }, { status: 401 })
      : Response.json({ id, ...body })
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

  it('reports a missing card when Meta leaves the funding id out', async () => {
    numbers = [{ waba_id: '11', access_token: 'a' }]
    meta({ 11: {} })
    expect(await (await GET()).json()).toEqual({ state: 'missing', waba_id: '11' })
    const [url, init] = metaFetch.mock.calls[0]
    expect(url).toContain('/11?fields=id,primary_funding_id')
    expect(init.headers).toEqual({ Authorization: 'Bearer plain:a' })
  })

  it('names the account without a card when another one has it', async () => {
    numbers = [
      { waba_id: '11', access_token: 'a' },
      { waba_id: '11', access_token: 'a' },
      { waba_id: '22', access_token: 'b' },
    ]
    meta({ 11: { primary_funding_id: '99' }, 22: {} })
    expect(await (await GET()).json()).toEqual({ state: 'missing', waba_id: '22' })
    expect(metaFetch).toHaveBeenCalledTimes(2)
  })

  it('reports the card once every account has one', async () => {
    numbers = [{ waba_id: '11', access_token: 'a' }]
    meta({ 11: { primary_funding_id: '99' } })
    expect(await (await GET()).json()).toEqual({ state: 'added', waba_id: '11' })
  })

  it('never claims a card is added when Meta refuses to answer', async () => {
    numbers = [
      { waba_id: '11', access_token: 'a' },
      { waba_id: '22', access_token: 'b' },
    ]
    meta({ 11: { primary_funding_id: '99' }, 22: 'error' })
    expect(await (await GET()).json()).toEqual({ state: 'unknown', waba_id: '22' })
  })
})
