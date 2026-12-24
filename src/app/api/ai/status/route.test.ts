import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  config: vi.fn(),
  unlocked: true,
  rows: {} as Record<string, unknown>,
}))

vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: () => ({}) }))
vi.mock('@/lib/ai/config', () => ({ loadAiConfig: h.config }))
vi.mock('@/lib/platform/plan', () => ({
  loadAiAccess: async () => ({ unlocked: h.unlocked, managed: true }),
}))
vi.mock('@/lib/auth/account', () => ({
  getCurrentAccount: async () => ({
    accountId: 'acc',
    supabase: {
      from: (table: string) => {
        const result = { error: null, ...(h.rows[table] as object) }
        const query = {
          select: () => query,
          eq: () => query,
          neq: async () => result,
          maybeSingle: async () => result,
        }
        return query
      },
    },
  }),
  toErrorResponse: (err: unknown) => {
    throw err
  },
}))

import { GET } from './route'

const status = async () => (await GET()).json()

describe('GET /api/ai/status', () => {
  beforeEach(() => {
    h.unlocked = true
    h.rows = {
      ai_rules: { count: 2 },
      alert_settings: { data: { no_reply_on: true } },
      ai_configs: { data: { is_active: true } },
    }
    h.config.mockImplementation(async (_db, _account, opts) => ({
      model: opts.use === 'rules' ? 'rules-model' : 'agent-model',
      autoReplyEnabled: true,
    }))
  })

  it('says what runs, and on which model', async () => {
    expect(await status()).toEqual({
      agent: 'answering',
      supervision: 'watching',
      rules_on: 2,
      no_reply_on: true,
      agent_model: 'agent-model',
      supervision_model: 'rules-model',
    })
  })

  it('tells suggesting apart from answering', async () => {
    h.config.mockResolvedValue({ model: 'own', autoReplyEnabled: false })
    expect(await status()).toMatchObject({ agent: 'suggesting' })
  })

  it('tells switched off apart from no key', async () => {
    h.config.mockResolvedValue(null)
    expect(await status()).toMatchObject({ agent: 'not_ready', supervision: 'not_ready' })
    h.rows.ai_configs = { data: null }
    expect(await status()).toMatchObject({ agent: 'off' })
  })

  it('shows supervision and its alerts as locked without a pack', async () => {
    h.unlocked = false
    expect(await status()).toMatchObject({ supervision: 'locked', no_reply_on: false })
  })
})
