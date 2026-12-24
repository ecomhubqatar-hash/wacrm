import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  managed: true,
  writes: [] as [string, unknown][],
}))

vi.mock('@/lib/platform/plan', () => ({
  loadAiAccess: async () => ({ unlocked: true, managed: h.managed }),
}))
vi.mock('@/lib/auth/account', () => {
  const row = { id: 'cfg-1', system_prompt: 'Hi', is_active: true, embeddings_api_key: null }
  const write = (kind: string) => (patch?: unknown) => ({
    eq: async () => (h.writes.push([kind, patch]), { error: null }),
  })
  const ctx = {
    accountId: 'acc-1',
    userId: 'user-1',
    role: 'admin',
    supabase: {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row, error: null }) }) }),
        update: write('update'),
        delete: write('delete'),
      }),
    },
  }
  return {
    getCurrentAccount: async () => ctx,
    requireRole: async () => ctx,
    toErrorResponse: () => Response.json({}, { status: 403 }),
  }
})

import { DELETE, GET, POST } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'

beforeEach(() => {
  __resetRateLimitForTests()
  h.managed = true
  h.writes = []
})

describe('/api/ai/config', () => {
  it.each([true, false])('never sets a provider or key (client: %s)', async (managed) => {
    h.managed = managed
    const res = await POST(
      new Request('http://t/api/ai/config', {
        method: 'POST',
        body: JSON.stringify({
          provider: 'openai',
          model: 'm',
          base_url: 'https://8.8.8.8/v1',
          api_key: 'sk-client',
          embeddings_api_key: 'sk-other',
          system_prompt: 'Be brief',
        }),
      }),
    )
    expect(res.status).toBe(200)
    expect(h.writes).toEqual([
      [
        'update',
        {
          system_prompt: 'Be brief',
          is_active: false,
          auto_reply_enabled: false,
          auto_reply_max_per_conversation: 3,
        },
      ],
    ])
  })

  it('says nothing about the provider or key', async () => {
    const body = await (await GET()).json()
    expect(body).toMatchObject({ configured: true, is_active: true, has_embeddings_key: false })
    expect(Object.keys(body)).not.toEqual(expect.arrayContaining(['provider']))
    expect(JSON.stringify(body)).not.toMatch(/"(api_key|has_key|model|base_url)"/)
  })

  it("keeps the shared key when the owner's own AI agent is removed", async () => {
    await DELETE()
    h.managed = false
    await DELETE()
    expect(h.writes[0][0]).toBe('delete')
    expect(h.writes[1][0]).toBe('update')
    expect(h.writes[1][1]).not.toHaveProperty('api_key')
  })
})
