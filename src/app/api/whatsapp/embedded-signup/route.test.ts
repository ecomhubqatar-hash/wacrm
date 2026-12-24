import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  state: {
    role: 'admin',
    exchangeFails: false,
    saveStatus: 200,
    saveBody: null as Record<string, unknown> | null,
    updates: [] as unknown[],
    syncCalls: [] as string[],
    apiNumbers: [{ id: 'n1' }] as unknown[],
    found: null as string | null,
  },
}))

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      body,
      status: init?.status ?? 200,
      ok: (init?.status ?? 200) < 400,
      json: async () => body,
    }),
  },
}))
vi.mock('@/lib/i18n/translate', () => ({ getT: () => (k: string) => k }))

vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => {
      const q = {
        update: (p: unknown) => {
          h.state.updates.push(p)
          return q
        },
        eq: () => q,
        then: (r: (v: unknown) => void) => r({ error: null }),
      }
      return q
    },
  }),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: async (min: string) => {
    if (min === 'admin' && h.state.role !== 'admin') throw Object.assign(new Error('forbidden'), { status: 403 })
    return {
      accountId: 'acc-1',
      userId: 'u1',
      supabase: {
        from: () => {
          const q = {
            select: () => q,
            limit: async () => ({ data: h.state.apiNumbers, error: null }),
            eq: () => q,
            then: (r: (v: unknown) => void) => r({ error: null }),
          }
          return q
        },
      },
    }
  },
  toErrorResponse: (e: { status?: number }) => ({ status: e.status ?? 500, ok: false }),
}))

vi.mock('@/lib/whatsapp/embedded-signup', () => ({
  embeddedSignupPublicConfig: () => ({ appId: 'app', configId: 'cfg' }),
  exchangeSignupCode: async () => {
    if (h.state.exchangeFails) throw new Error('bad code')
    return 'token-xyz'
  },
  findSignupPhoneNumber: async () => h.state.found,
  requestSmbAppData: async ({ syncType }: { syncType: string }) => {
    h.state.syncCalls.push(syncType)
    return 'req-' + syncType
  },
}))

vi.mock('../config/route', () => ({
  POST: async (req: Request) => {
    h.state.saveBody = (await req.json()) as Record<string, unknown>
    const ok = h.state.saveStatus < 400
    return { ok, status: h.state.saveStatus, json: async () => ({ success: ok }) }
  },
}))

import { GET, POST } from './route'

function post(body: unknown) {
  return new Request('https://crm.test/api/whatsapp/embedded-signup', {
    method: 'POST',
    body: JSON.stringify(body),
  })
}

beforeEach(() => {
  h.state = { role: 'admin', exchangeFails: false, saveStatus: 200, saveBody: null, updates: [], syncCalls: [], apiNumbers: [{ id: 'n1' }], found: null }
})

describe('embedded signup', () => {
  it('GET returns the public ids for admins', async () => {
    const res = (await GET()) as unknown as { body: unknown; status: number }
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ appId: 'app', configId: 'cfg' })
  })

  it('POST saves the number without a PIN, marks it registered and requests both syncs', async () => {
    const res = (await POST(post({ code: 'c', waba_id: '111', phone_number_id: '222' }))) as unknown as {
      status: number
      body: Record<string, unknown>
    }
    expect(res.status).toBe(200)
    expect(h.state.saveBody).toMatchObject({
      phone_number_id: '222',
      waba_id: '111',
      access_token: 'token-xyz',
      new_number: true,
    })
    expect(h.state.saveBody).not.toHaveProperty('pin')
    expect(h.state.updates).toEqual([
      { connection_type: 'business_app' },
      expect.objectContaining({ status: 'connected' }),
    ])
    expect(h.state.syncCalls).toEqual(['smb_app_state_sync', 'history'])
    expect(res.body).toMatchObject({ coexistence: true, sync_requested: { contacts: true, history: true } })
  })

  it('POST refuses a phone app number while there is no API number', async () => {
    h.state.apiNumbers = []
    const res = (await POST(post({ code: 'c', waba_id: '111', phone_number_id: '222' }))) as unknown as { status: number }
    expect(res.status).toBe(403)
    expect(h.state.saveBody).toBeNull()
  })

  it('POST registers an API number with the PIN, even as the first one', async () => {
    h.state.apiNumbers = []
    const api = { code: 'c', waba_id: '111', phone_number_id: '222', mode: 'api' }
    const noPin = (await POST(post({ ...api, pin: '12' }))) as unknown as { status: number }
    expect(noPin.status).toBe(400)
    const res = (await POST(post({ ...api, pin: '123456' }))) as unknown as { status: number }
    expect(res.status).toBe(200)
    expect(h.state.saveBody).toMatchObject({ pin: '123456', new_number: true })
    expect(h.state.updates).toEqual([])
    expect(h.state.syncCalls).toEqual([])
  })

  it('POST looks the number up when Meta reports only the WABA', async () => {
    const none = (await POST(post({ code: 'c', waba_id: '111' }))) as unknown as { status: number }
    expect(none.status).toBe(422)
    expect(h.state.saveBody).toBeNull()
    h.state.found = '333'
    const res = (await POST(post({ code: 'c', waba_id: '111' }))) as unknown as {
      status: number
      body: Record<string, unknown>
    }
    expect(res.status).toBe(200)
    expect(res.body.phone_number_id).toBe('333')
    expect(h.state.saveBody).toMatchObject({ phone_number_id: '333' })
  })

  it('POST rejects missing or non-numeric ids', async () => {
    const res = (await POST(post({ code: 'c', waba_id: 'abc', phone_number_id: '222' }))) as unknown as { status: number }
    expect(res.status).toBe(400)
    expect(h.state.saveBody).toBeNull()
  })

  it('POST stops when Meta rejects the code', async () => {
    h.state.exchangeFails = true
    const res = (await POST(post({ code: 'c', waba_id: '111', phone_number_id: '222' }))) as unknown as { status: number }
    expect(res.status).toBe(502)
    expect(h.state.saveBody).toBeNull()
  })

  it('POST passes through a failed save and skips the syncs', async () => {
    h.state.saveStatus = 409
    const res = (await POST(post({ code: 'c', waba_id: '111', phone_number_id: '222' }))) as unknown as { status: number }
    expect(res.status).toBe(409)
    expect(h.state.syncCalls).toEqual([])
  })

  it('rejects non-admins', async () => {
    h.state.role = 'agent'
    const res = (await POST(post({ code: 'c', waba_id: '111', phone_number_id: '222' }))) as unknown as { status: number }
    expect(res.status).toBe(403)
  })
})
