import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  state: {
    role: 'admin' as string,
    message: { id: 'm1', conversation_id: 'c1' } as Record<string, unknown> | null,
    conversationAccount: 'acc-1',
    latest: { content_text: 'earlier', created_at: '2026-12-01T00:00:00Z' } as Record<string, unknown> | null,
    ops: [] as { table: string; op: string; payload?: unknown }[],
  },
}))

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({ body, status: init?.status ?? 200 }),
  },
}))

vi.mock('@/lib/i18n/translate', () => ({ getT: () => (k: string) => k }))

function fakeSupabase() {
  return {
    from(table: string) {
      const filters: [string, unknown][] = []
      let op = 'select'
      let payload: unknown
      const q = {
        select: () => q,
        eq: (col: string, val: unknown) => {
          filters.push([col, val])
          return q
        },
        order: () => q,
        limit: () => q,
        delete: () => {
          op = 'delete'
          return q
        },
        update: (p: unknown) => {
          op = 'update'
          payload = p
          return q
        },
        maybeSingle: async () => {
          if (table === 'messages' && filters.some(([c]) => c === 'id')) {
            return { data: h.state.message, error: null }
          }
          if (table === 'messages') return { data: h.state.latest, error: null }
          if (table === 'conversations') {
            const acc = filters.find(([c]) => c === 'account_id')?.[1]
            return { data: acc === h.state.conversationAccount ? { id: 'c1' } : null, error: null }
          }
          return { data: null, error: null }
        },
        then: (resolve: (v: unknown) => void) => {
          h.state.ops.push({ table, op, payload })
          resolve({ error: null })
        },
      }
      return q
    },
  }
}

vi.mock('@/lib/auth/account', () => {
  class ForbiddenError extends Error {
    status = 403
  }
  return {
    requireRole: async (min: string) => {
      const rank: Record<string, number> = { viewer: 1, agent: 2, admin: 3, owner: 4 }
      if (rank[h.state.role] < rank[min]) throw new ForbiddenError('forbidden')
      return { supabase: fakeSupabase(), accountId: 'acc-1', userId: 'u1' }
    },
    toErrorResponse: (err: { message: string; status?: number }) => ({
      body: { error: err.message },
      status: err.status ?? 500,
    }),
  }
})

import { DELETE } from './route'

const call = (id = 'm1') =>
  DELETE(new Request('http://x'), { params: Promise.resolve({ id }) }) as unknown as Promise<{
    status: number
    body: Record<string, unknown>
  }>

beforeEach(() => {
  h.state.role = 'admin'
  h.state.message = { id: 'm1', conversation_id: 'c1' }
  h.state.conversationAccount = 'acc-1'
  h.state.latest = { content_text: 'earlier', created_at: '2026-12-01T00:00:00Z' }
  h.state.ops = []
})

describe('DELETE /api/messages/:id', () => {
  it('lets an admin delete and rebuilds the conversation preview', async () => {
    const res = await call()
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ deleted: 'm1', last_message_text: 'earlier' })
    expect(h.state.ops).toContainEqual({ table: 'messages', op: 'delete', payload: undefined })
    expect(h.state.ops).toContainEqual({
      table: 'conversations',
      op: 'update',
      payload: { last_message_text: 'earlier', last_message_at: '2026-12-01T00:00:00Z' },
    })
  })

  it('refuses agents', async () => {
    h.state.role = 'agent'
    const res = await call()
    expect(res.status).toBe(403)
    expect(h.state.ops).toEqual([])
  })

  it('answers 404 for a message in another account and deletes nothing', async () => {
    h.state.conversationAccount = 'acc-other'
    const res = await call()
    expect(res.status).toBe(404)
    expect(h.state.ops).toEqual([])
  })

  it('answers 404 for an unknown message', async () => {
    h.state.message = null
    const res = await call('nope')
    expect(res.status).toBe(404)
  })
})
