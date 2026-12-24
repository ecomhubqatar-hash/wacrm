import { beforeEach, expect, it, vi } from 'vitest'

let role: string
let updates: unknown[]

// The workspace is closed: my_workspace_open() says no.
vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    rpc: async () => ({ data: false, error: null }),
    from: (table: string) => {
      const q = {
        select: () => q,
        eq: () => q,
        maybeSingle: async () => ({
          data:
            table === 'profiles'
              ? { account_id: 'a1', account_role: role }
              : { id: 'a1', name: 'Shop' },
          error: null,
        }),
      }
      return q
    },
  }),
}))
vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: () => ({
      update: (row: unknown) => ({
        eq: async (_: string, id: string) => (updates.push([id, row]), { error: null }),
      }),
    }),
  }),
}))

const { POST } = await import('./route')
const ask = (body: unknown) =>
  POST(new Request('https://x.test', { method: 'POST', body: JSON.stringify(body) }))

beforeEach(() => {
  role = 'owner'
  updates = []
})

it('lets an admin of a closed workspace choose how to pay, and nothing else', async () => {
  expect((await ask({ period: 'monthly' })).status).toBe(200)
  expect(updates).toEqual([['a1', { requested_period: 'monthly' }]])
  expect((await ask({ period: 'weekly' })).status).toBe(400)
  expect((await ask({ numbers: 2 })).status).toBe(402)
  role = 'agent'
  expect((await ask({ period: 'yearly' })).status).toBe(403)
  expect(updates).toHaveLength(1)
})
