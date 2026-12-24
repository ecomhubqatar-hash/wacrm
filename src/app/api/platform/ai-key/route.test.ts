import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ForbiddenError } from '@/lib/auth/account'
import { AiError } from '@/lib/ai/types'

const h = vi.hoisted(() => ({
  admin: true,
  row: null as Record<string, unknown> | null,
  rejects: false,
  tried: [] as unknown[],
  writes: [] as unknown[],
}))

vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({}) }))
vi.mock('@/lib/platform/admin', () => ({
  requirePlatformAdmin: async () => {
    if (!h.admin) throw new ForbiddenError()
    return 'boss'
  },
}))
vi.mock('@/lib/ai/platform-key', () => ({ platformAccountId: async () => 'own' }))
vi.mock('@/lib/ai/validate', () => ({
  validateAiCredentials: async (c: { provider: string; model: string; apiKey: string }) => {
    h.tried.push([c.provider, c.model, c.apiKey])
    if (h.rejects) throw new AiError('Anthropic rejected the API key', { code: 'invalid_key' })
  },
}))
vi.mock('@/lib/whatsapp/encryption', () => ({ encrypt: (v: string) => `enc:${v}` }))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: h.row, error: null }) }) }),
      update: (patch: unknown) => ({
        eq: async (_: string, id: string) => (h.writes.push(['update', id, patch]), { error: null }),
      }),
      insert: async (row: unknown) => (h.writes.push(['insert', row]), { error: null }),
    }),
  }),
}))

import { DELETE, GET, PUT } from './route'

const put = (api_key: unknown) =>
  PUT(new Request('http://t', { method: 'PUT', body: JSON.stringify({ api_key }) }))

beforeEach(() => {
  h.admin = true
  h.row = null
  h.rejects = false
  h.tried = []
  h.writes = []
})

describe('/api/platform/ai-key', () => {
  it('is only for the people who run this install', async () => {
    h.admin = false
    expect((await GET()).status).toBe(403)
    expect((await put('sk-ant-1')).status).toBe(403)
    expect((await DELETE()).status).toBe(403)
    expect(h.writes).toEqual([])
  })

  it('tries a key before saving it, and never returns it', async () => {
    expect((await put(' ')).status).toBe(400)
    h.rejects = true
    const refused = await put('sk-ant-bad')
    expect(refused.status).toBe(400)
    expect((await refused.json()).error).toMatch(/rejected/)
    expect(h.writes).toEqual([])

    h.rejects = false
    expect(await (await put(' sk-ant-1 ')).json()).toEqual({ connected: true })
    expect(h.tried.at(-1)).toEqual(['anthropic', 'claude-sonnet-5-6', 'sk-ant-1'])
    expect(h.writes).toEqual([
      ['insert', expect.objectContaining({ account_id: 'own', api_key: 'enc:sk-ant-1' })],
    ])
  })

  it("replaces only the key and the model it was tested with", async () => {
    h.row = { provider: 'anthropic', model: 'claude-x', api_key: 'enc:old' }
    expect(await (await GET()).json()).toEqual({ connected: true })
    await put('sk-ant-2')
    await DELETE()
    expect(h.writes).toEqual([
      [
        'update',
        'own',
        {
          provider: 'anthropic',
          model: 'claude-sonnet-5-6',
          base_url: null,
          api_key: 'enc:sk-ant-2',
        },
      ],
      ['update', 'own', { api_key: null }],
    ])
  })
})
