import { beforeEach, expect, it, vi } from 'vitest'
import { AiError, type AiConfig } from '@/lib/ai/types'

const h = vi.hoisted(() => ({
  claim: vi.fn(),
  giveBack: vi.fn(),
  readChat: vi.fn(),
  unlocked: vi.fn(),
  alert: vi.fn(),
}))
vi.mock('@/lib/ai/credits', () => ({ claimAiCredits: h.claim, giveBackAiCredits: h.giveBack }))
vi.mock('@/lib/ai/config', () => ({ loadAiConfig: async () => ({ managed: true }) }))
vi.mock('@/lib/ai/context', () => ({
  buildConversationContext: async () => [{ role: 'user', content: 'Where is my order?' }],
}))
vi.mock('@/lib/ai/usage', () => ({ logAiUsage: vi.fn() }))
vi.mock('@/lib/platform/plan', () => ({ hasAiAddon: h.unlocked }))
vi.mock('@/lib/ai/admin-client', () => ({ supabaseAdmin: vi.fn() }))
vi.mock('./alert', () => ({ alertPerson: h.alert }))
vi.mock('./team', () => ({ loadTeam: async () => ({ managerId: 'boss' }) }))
vi.mock('./ask', () => ({ readChat: h.readChat }))

import { askForSetup } from './server'
import { watchInbound } from './watch'

const rows: Record<string, unknown[]> = {
  ai_rules: [{ id: 'r', name: 'Late', when_text: 'Late', actions: [], status: 'suggest' }],
  ai_rule_events: [],
  messages: [
    { message_id: 'm', content_type: 'text', content_text: 'Hi', created_at: '2026-01-01T00:00:00Z' },
  ],
}
const db = {
  from(table: string) {
    const query: object = new Proxy(
      {},
      {
        get: (_, key) =>
          key === 'then'
            ? (resolve: (value: unknown) => void) => resolve({ data: rows[table], error: null })
            : () => query,
      },
    )
    return query
  },
  rpc: async () => ({ data: true, error: null }),
}
const watch = () =>
  watchInbound(
    { accountId: 'a', conversationId: 'c', contactId: 'p', messageId: 'm' },
    db as never,
    0,
  )

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.claim.mockResolvedValue(true)
  h.unlocked.mockResolvedValue(true)
  h.readChat.mockResolvedValue({ matches: [], summary: '', usage: null })
})

it('takes one credit to check a chat', async () => {
  await watch()
  expect(h.claim).toHaveBeenCalledExactlyOnceWith('a', true, 'pack')
  expect(h.readChat).toHaveBeenCalledOnce()
  expect(h.giveBack).not.toHaveBeenCalled()
})

it('tells the manager when the last trial credit is used', async () => {
  await watch()
  expect(h.alert).not.toHaveBeenCalled()
  h.unlocked.mockResolvedValue(false)
  await watch()
  expect(h.alert).toHaveBeenCalledExactlyOnceWith(db, 'a', 'boss', [
    expect.objectContaining({ type: 'ai_trial_ended', conversationId: null }),
  ])
})

it('does not call the AI when the client has no credits left', async () => {
  h.claim.mockResolvedValue(false)
  await watch()
  expect(h.readChat).not.toHaveBeenCalled()
})

it('gives the credit back when the AI fails', async () => {
  h.readChat.mockRejectedValue(new Error('down'))
  await watch()
  expect(h.giveBack).toHaveBeenCalledExactlyOnceWith('a', true, 'pack')
})

it("hides the provider's error only on the shared key", async () => {
  const fail = () => Promise.reject(new AiError('Key sk-1 has no credit', { code: 'x' }))
  await expect(askForSetup({ managed: true } as AiConfig, fail())).rejects.not.toThrow(/sk-1/)
  await expect(askForSetup({ managed: false } as AiConfig, fail())).rejects.toThrow(/sk-1/)
})
