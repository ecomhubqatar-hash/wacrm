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
  aiAddon = 'free',
  packId: string | null = null,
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
            ? { status: 'active', paid_until: null, ai_addon: aiAddon, ai_pack_id: packId }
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

  it('returns null while the AI add-on is locked', async () => {
    const db = dbReturning({ ...ROW, is_active: true }, 'off')
    expect(await loadAiConfig(db, 'acct')).toBeNull()
  })

  it("runs a client on a pack with the platform owner's key and their own prompt", async () => {
    const row = { ...ROW, is_active: true, api_key: null, system_prompt: 'We sell shoes' }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await loadAiConfig(dbReturning(row, 'paid', 'p1'), 'acct')).toBeNull()
    h.platformAi = { provider: 'anthropic', model: 'm', baseUrl: null, apiKey: 'owner' }
    expect(await loadAiConfig(dbReturning(row, 'paid', 'p1'), 'acct')).toMatchObject({
      provider: 'anthropic',
      apiKey: 'owner',
      managed: true,
      systemPrompt: 'We sell shoes',
    })
    // Without a pack there is no shared key to fall back on.
    expect(await loadAiConfig(dbReturning(row, 'free'), 'acct')).toBeNull()
  })

  it('returns null when there is no row', async () => {
    expect(
      await loadAiConfig(dbReturning(null), 'acct', { requireActive: false }),
    ).toBeNull()
  })
})
