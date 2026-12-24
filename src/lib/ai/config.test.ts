import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

// decrypt is identity in tests so we don't depend on real ciphertext.
vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: (v: string) => `plain:${v}`,
}))

const h = vi.hoisted(() => ({ platformAi: null as object | null }))
vi.mock('./platform-key', () => ({ loadPlatformAi: async () => h.platformAi }))

import { loadAiConfig } from './config'

function dbReturning(
  row: Record<string, unknown> | null,
  plan: Record<string, unknown> = { ai_agent: 'own_key', ai_addon: 'off' },
): SupabaseClient {
  let table = ''
  const chain = {
    from: (name: string) => {
      table = name
      return chain
    },
    select: () => chain,
    eq: () => chain,
    maybeSingle: () =>
      Promise.resolve({
        data:
          table === 'account_plans'
            ? { status: 'active', paid_until: null, ai_pack_id: null, ...plan }
            : row,
        error: null,
      }),
  }
  return chain as unknown as SupabaseClient
}

const ROW = {
  provider: 'openai',
  model: 'gpt-x',
  base_url: null,
  api_key: 'enc-key',
  system_prompt: null,
  is_active: false,
  auto_reply_enabled: false,
  auto_reply_max_per_conversation: 3,
  embeddings_api_key: null,
}

describe('loadAiConfig requireActive', () => {
  it('returns null for an inactive config by default', async () => {
    expect(await loadAiConfig(dbReturning(ROW), 'acct')).toBeNull()
  })

  it('returns the config when requireActive is false (Playground path)', async () => {
    const config = await loadAiConfig(dbReturning(ROW), 'acct', {
      requireActive: false,
    })
    expect(config).not.toBeNull()
    expect(config!.provider).toBe('openai')
    expect(config!.baseUrl).toBeNull()
    expect(config!.apiKey).toBe('plain:enc-key')
  })

  it("runs the plan's AI agent with the platform owner's key and the client's prompt", async () => {
    const row = { ...ROW, is_active: true, api_key: null, system_prompt: 'We sell shoes' }
    const included = { ai_agent: 'included', ai_addon: 'off' }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await loadAiConfig(dbReturning(row, included), 'acct')).toBeNull()
    h.platformAi = { provider: 'anthropic', model: 'm', baseUrl: null, apiKey: 'owner' }
    expect(await loadAiConfig(dbReturning(row, included), 'acct')).toMatchObject({
      provider: 'anthropic',
      apiKey: 'owner',
      managed: true,
      systemPrompt: 'We sell shoes',
    })
    // On their own key there is no shared one to fall back on.
    expect(await loadAiConfig(dbReturning(row), 'acct')).toBeNull()
  })

  it('gives rules a config with a pack or trial, without an AI agent set up', async () => {
    h.platformAi = { provider: 'anthropic', model: 'm', baseUrl: null, apiKey: 'owner' }
    const rules = (row: Record<string, unknown> | null, plan: Record<string, unknown>) =>
      loadAiConfig(dbReturning(row, plan), 'acct', { use: 'rules' })
    const trial = (left: number) => ({ ai_addon: 'trial', ai_extra_credits: left })
    expect(await rules(null, trial(1))).toMatchObject({ apiKey: 'owner', managed: true })
    expect(await rules(ROW, { ai_addon: 'paid', ai_pack_id: 'p' })).toMatchObject({ managed: true })
    expect(await rules(ROW, trial(0))).toBeNull()
    expect(await rules(ROW, { ai_addon: 'off' })).toBeNull()
    expect(await rules(ROW, { ai_addon: 'free' })).toMatchObject({ apiKey: 'plain:enc-key' })
  })

  it('picks the Claude model for the job, whatever the row says', async () => {
    const own = { ...ROW, provider: 'anthropic', model: 'claude-old', is_active: true }
    const plan = { ai_agent: 'own_key', ai_addon: 'free' }
    expect((await loadAiConfig(dbReturning(own, plan), 'acct'))!.model).toBe('claude-sonnet-5-6')
    expect((await loadAiConfig(dbReturning(own, plan), 'acct', { use: 'rules' }))!.model).toBe(
      'claude-haiku-5-5',
    )

    h.platformAi = { provider: 'anthropic', model: 'claude-old', baseUrl: null, apiKey: 'owner' }
    const client = { ai_agent: 'included', ai_addon: 'trial', ai_extra_credits: 5 }
    expect((await loadAiConfig(dbReturning(own, client), 'acct'))!.model).toBe('claude-sonnet-5-6')
    expect((await loadAiConfig(dbReturning(own, client), 'acct', { use: 'rules' }))!.model).toBe(
      'claude-haiku-5-5',
    )
  })

  it('returns null when there is no row', async () => {
    expect(
      await loadAiConfig(dbReturning(null), 'acct', { requireActive: false }),
    ).toBeNull()
  })
})
