import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  state: {
    role: 'admin' as string,
    /** Conversation ids that belong to the caller's account. */
    owned: ['c1', 'c2'] as string[],
    ops: [] as { table: string; op: string; filters: [string, unknown][]; payload?: unknown }[],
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
        eq: (c: string, v: unknown) => (filters.push([c, v]), q),
        in: (c: string, v: unknown) => (filters.push([c, v]), q),
        delete: () => ((op = 'delete'), q),
        update: (p: unknown) => ((op = 'update'), (payload = p), q),
        then: (resolve: (v: unknown) => void) => {
          if (op === 'select') {
            const wanted = (filters.find(([c]) => c === 'id')?.[1] as string[]) ?? []
            resolve({ data: wanted.filter((id) => h.state.owned.includes(id)).map((id) => ({ id })), error: null })
            return
          }
          h.state.ops.push({ table, op, filters, payload })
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

import { POST } from './route'

const call = (body: unknown) =>
  POST(new Request('http://x', { method: 'POST', body: JSON.stringify(body) })) as unknown as Promise<{
    status: number
    body: Record<string, unknown>
  }>

beforeEach(() => {
  h.state.role = 'admin'
  h.state.owned = ['c1', 'c2']
  h.state.ops = []
})

describe('POST /api/conversations/delete', () => {
  it('unlinks deals, then deletes only the chats in the caller account', async () => {
    const res = await call({ ids: ['c1', 'c2', 'other-account'] })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ deleted: ['c1', 'c2'] })
    expect(h.state.ops.map((o) => `${o.table}:${o.op}`)).toEqual(['deals:update', 'conversations:delete'])
    const del = h.state.ops[1]
    expect(del.filters).toContainEqual(['account_id', 'acc-1'])
    expect(del.filters).toContainEqual(['id', ['c1', 'c2']])
    expect(h.state.ops[0].payload).toEqual({ conversation_id: null })
  })

  it('refuses agents', async () => {
    h.state.role = 'agent'
    const res = await call({ ids: ['c1'] })
    expect(res.status).toBe(403)
    expect(h.state.ops).toEqual([])
  })

  it('rejects an empty list', async () => {
    const res = await call({ ids: [] })
    expect(res.status).toBe(400)
  })

  it('deletes nothing when no id belongs to the account', async () => {
    const res = await call({ ids: ['x'] })
    expect(res.body).toEqual({ deleted: [] })
    expect(h.state.ops).toEqual([])
  })
})
