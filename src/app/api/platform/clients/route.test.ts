import { beforeEach, describe, expect, it, vi } from 'vitest'

let user: { id: string } | null
let admins: string[]
let upserted: Record<string, unknown>[]
let rpcCalls: unknown[]
let upsertError: { code: string } | null

vi.mock('@/lib/supabase/server', () => ({
  createClient: async () => ({ auth: { getUser: async () => ({ data: { user } }) },
    rpc: async () => ({ data: true, error: null }),
  }),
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
    rpc: async (...args: unknown[]) => (rpcCalls.push(args), { data: '2027-01-24', error: null }),
    from: (table: string) => {
      let id = ''
      const q = {
        select: () => q,
        match: () => q,
        order: () => q,
        range: async () => ({ data: TABLES[table] ?? [], error: null }),
        eq: (_: string, value: string) => ((id = value), q),
        maybeSingle: async () => ({
          data: admins.includes(id) ? { user_id: id, account_id: 'own' } : null,
          error: null,
        }),
        upsert: (row: Record<string, unknown>) => (upserted.push(row), q),
        then: (r: (v: unknown) => void) => r({ error: null }),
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

const { POST } = await import('./[accountId]/payments/route')
const { PUT } = await import('../settings/route')

const patch = (body: unknown, accountId = 'a1') =>
  PATCH(new Request('https://x.test', { method: 'PATCH', body: JSON.stringify(body) }), {
    params: Promise.resolve({ accountId }),
  })

const pay = (body: unknown) =>
  POST(new Request('https://x.test', { method: 'POST', body: JSON.stringify(body) }), {
    params: Promise.resolve({ accountId: 'a1' }),
  })

const putSettings = (body: unknown) =>
  PUT(new Request('https://x.test', { method: 'PUT', body: JSON.stringify(body) }))

beforeEach(() => {
  user = { id: 'boss' }
  admins = ['boss']
  upserted = []
  rpcCalls = []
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
      {
        account_id: 'a1',
        free_extra_numbers: 2,
        requested_extra_numbers: 0,
        updated_by: 'boss',
      },
    ])
  })

  it('unlocks AI with a pack, answers the request, and adds credits', async () => {
    expect((await patch({ ai_addon: 'yes' })).status).toBe(400)
    // A client can't have AI without a pack, not even for free: it wouldn't be counted.
    expect((await patch({ ai_addon: 'paid' })).status).toBe(400)
    expect((await patch({ ai_addon: 'free' })).status).toBe(400)
    expect((await patch({ add_ai_credits: -5 })).status).toBe(400)
    expect((await patch({ ai_addon: 'free', ai_pack_id: 'p1' }, 'own')).status).toBe(400)
    expect(upserted).toEqual([])
    expect((await patch({ ai_addon: 'paid', ai_pack_id: 'p1' })).status).toBe(200)
    expect((await patch({ ai_addon: 'off' })).status).toBe(200)
    const answered = {
      ai_requested: false,
      ai_requested_pack_id: null,
      ai_topup_requested: false,
    }
    expect(upserted).toEqual([
      { account_id: 'a1', ai_addon: 'paid', ai_pack_id: 'p1', ...answered, updated_by: 'boss' },
      { account_id: 'a1', ai_addon: 'off', ...answered, updated_by: 'boss' },
    ])
    expect(rpcCalls).toEqual([])
    expect((await patch({ add_ai_credits: 1000 })).status).toBe(200)
    expect(rpcCalls).toHaveLength(1)
    upserted = []
    expect((await patch({ ai_agent: 'own_key' })).status).toBe(400)
    expect((await patch({ add_agent_credits: 1.5 })).status).toBe(400)
    expect((await patch({ add_agent_credits: 700 })).status).toBe(200)
    expect(upserted).toEqual([
      { account_id: 'a1', ai_agent: 'included', agent_topup_requested: null, updated_by: 'boss' },
    ])
    expect(rpcCalls.map((call) => (call as [string, object])[1])).toEqual([
      { p_account_id: 'a1', p_credits: 1000, p_balance: 'pack' },
      { p_account_id: 'a1', p_credits: 700, p_balance: 'agent' },
    ])
  })

  it('rejects bad values and unknown clients', async () => {
    expect((await patch({ free_extra_numbers: -1 })).status).toBe(400)
    expect((await patch({})).status).toBe(400)
    expect(upserted).toEqual([])
    upsertError = { code: '23503' }
    expect((await patch({ free_extra_numbers: 1 })).status).toBe(404)
  })

  it('opens, dates and locks a client, but never the owner\'s own workspace', async () => {
    expect((await patch({ status: 'active', paid_until: '2027-01-31' })).status).toBe(200)
    expect((await patch({ status: 'locked' })).status).toBe(200)
    expect(upserted).toHaveLength(2)
    expect((await patch({ status: 'pending' })).status).toBe(400)
    expect((await patch({ paid_until: '2027-02-30' })).status).toBe(400)
    expect((await patch({ status: 'locked' }, 'own')).status).toBe(400)
    expect((await patch({ paid_until: '2027-01-31' }, 'own')).status).toBe(400)
    expect(upserted).toHaveLength(2)
  })

  it('records valid payments only, and only for the platform owner', async () => {
    const payment = { amount: 200, months: 1, method: 'cash' }
    expect(await (await pay(payment)).json()).toEqual({
      status: 'active',
      paid_until: '2027-01-24',
      billing_period: 'monthly',
      requested_period: null,
    })
    // Numbers added mid-year: written down, the client's dates don't change.
    expect(await (await pay({ ...payment, months: 0 })).json()).toEqual({})
    expect(rpcCalls).toHaveLength(2)
    for (const bad of [{ amount: -1 }, { months: 37 }, { months: 1.5 }, { method: 'online' }]) {
      expect((await pay({ ...payment, ...bad })).status).toBe(400)
    }
    user = { id: 'u1' }
    expect((await pay(payment)).status).toBe(403)
    expect(rpcCalls).toHaveLength(2)
  })

  it('cleans up the contact number and rejects bad prices', async () => {
    const settings = {
      currency: 'qar',
      yearly_price: 199.999,
      monthly_price: 25,
      trial_days: 3,
      extra_number_price: null,
      contact_whatsapp: '+974 5555-5555',
      payment_instructions: ' ',
    }
    upserted = []
    expect(await (await putSettings(settings)).json()).toEqual({
      currency: 'QAR',
      yearly_price: 200,
      monthly_price: 25,
      trial_days: 3,
      extra_number_price: null,
      contact_whatsapp: '97455555555',
      payment_instructions: null,
    })
    expect((await putSettings({ ...settings, yearly_price: -5 })).status).toBe(400)
    expect((await putSettings({ ...settings, trial_days: 91 })).status).toBe(400)
    expect((await putSettings({ ...settings, trial_days: null })).status).toBe(400)
    expect((await putSettings({ ...settings, currency: 'RIYAL' })).status).toBe(400)
  })
})
