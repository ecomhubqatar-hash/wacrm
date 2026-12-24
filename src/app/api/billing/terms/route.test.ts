import { beforeEach, expect, it, vi } from 'vitest'

import { TERMS_VERSION } from '@/lib/platform/terms'

let role: string
let rpcCalls: unknown[]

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
    rpc: async (...args: unknown[]) => (rpcCalls.push(args), { error: null }),
  }),
}))

const { POST } = await import('./route')
const accept = (version: unknown) =>
  POST(new Request('https://x.test', { method: 'POST', body: JSON.stringify({ version }) }))

beforeEach(() => {
  role = 'owner'
  rpcCalls = []
})

it('records an admin accepting the current terms for their own workspace', async () => {
  expect((await accept(TERMS_VERSION)).status).toBe(200)
  expect(rpcCalls).toEqual([
    ['accept_terms', { p_account_id: 'a1', p_user_id: 'u1', p_version: TERMS_VERSION }],
  ])
})

it('refuses an outdated version, and people who are not admins', async () => {
  expect((await accept('2020-01-01')).status).toBe(409)
  role = 'agent'
  expect((await accept(TERMS_VERSION)).status).toBe(403)
  expect(rpcCalls).toEqual([])
})
