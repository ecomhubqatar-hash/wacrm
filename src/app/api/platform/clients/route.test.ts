import { beforeEach, describe, expect, it, vi } from 'vitest'

let user: { id: string } | null
let admins: string[]
let upserted: Record<string, unknown>[]
let upsertError: { code: string } | null

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) } }),
}))

const TABLES: Record<string, unknown[]> = {
  accounts: [
    { id: 'a1', name: 'Shop', owner_user_id: 'u1', created_at: '2026-01-01' },
    { id: 'a2', name: 'Boutique', owner_user_id: 'u2', created_at: '2026-02-01' },
  ],
  profiles: [
    { user_id: 'u1', account_id: 'a1', email: 'shop@example.com' },
    { user_id: 'u3', account_id: 'a1', email: 'agent@example.com' },
    { user_id: 'u2', account_id: 'a2', email: 'boutique@example.com' },
  ],
  whatsapp_config: [{ account_id: 'a1' }, { account_id: 'a1' }],
  account_plans: [
    { account_id: 'a1', included_numbers: 1, paid_extra_numbers: 0, free_extra_numbers: 2 },
  ],
}

vi.mock('@/lib/flows/admin-client', () => ({
  supabaseAdmin: () => ({
    from: (table: string) => {
      let id = ''
      const q = {
        select: () => q,
        order: () => q,
        range: async () => ({ data: TABLES[table], error: null }),
        eq: (_: string, value: string) => ((id = value), q),
        maybeSingle: async () => ({
          data: admins.includes(id) ? { user_id: id } : null,
          error: null,
        }),
        upsert: (row: Record<string, unknown>) => (upserted.push(row), q),
        single: async () => ({
          data: upsertError
            ? null
            : { included_numbers: 1, paid_extra_numbers: 0, free_extra_numbers: 2 },
          error: upsertError,
        }),
      }
      return q
    },
  }),
}))

const { GET } = await import('./route')
const { PATCH } = await import('./[accountId]/route')

const patch = (body: unknown) =>
  PATCH(new Request('https://x.test', { method: 'PATCH', body: JSON.stringify(body) }), {
    params: Promise.resolve({ accountId: 'a1' }),
  })

beforeEach(() => {
  user = { id: 'boss' }
  admins = ['boss']
  upserted = []
  upsertError = null
})

describe('platform clients', () => {
  it('refuses signed-out users and workspace owners who do not run the install', async () => {
    user = null
    expect((await GET()).status).toBe(401)
    user = { id: 'u1' }
    expect((await GET()).status).toBe(403)
    expect((await patch({ free_extra_numbers: 5 })).status).toBe(403)
    expect(upserted).toEqual([])
  })

  it('lists clients with usage and limits, newest first', async () => {
    const { clients } = await (await GET()).json()
    expect(clients).toEqual([
      expect.objectContaining({ id: 'a2', members: 1, numbers_used: 0, number_limit: 1 }),
      expect.objectContaining({
        id: 'a1',
        owner_email: 'shop@example.com',
        members: 2,
        numbers_used: 2,
        number_limit: 3,
      }),
    ])
  })

  it('writes only the field that was sent, so free numbers never alter paid ones', async () => {
    const res = await patch({ free_extra_numbers: 2 })
    expect(await res.json()).toMatchObject({ number_limit: 3 })
    expect(upserted).toEqual([
      { account_id: 'a1', free_extra_numbers: 2, updated_by: 'boss' },
    ])
  })

  it('rejects bad values and unknown clients', async () => {
    expect((await patch({ free_extra_numbers: -1 })).status).toBe(400)
    expect((await patch({})).status).toBe(400)
    expect(upserted).toEqual([])
    upsertError = { code: '23503' }
    expect((await patch({ free_extra_numbers: 1 })).status).toBe(404)
  })
})
