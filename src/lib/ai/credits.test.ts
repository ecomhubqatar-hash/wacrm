import { beforeEach, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ rpc: vi.fn(), generate: vi.fn() }))
vi.mock('./admin-client', () => ({ supabaseAdmin: () => ({ rpc: h.rpc }) }))

vi.mock('./generate', () => ({ generateReply: h.generate }))

import { claimAiCredits, generateClaimedReply } from './credits'
import type { AiConfig } from './types'

beforeEach(() => {
  h.rpc.mockReset()
  h.generate.mockReset()
})

it('asks the database only for clients on the shared key', async () => {
  expect(await claimAiCredits('a', false, 'agent')).toBe(true)
  expect(h.rpc).not.toHaveBeenCalled()
  h.rpc.mockResolvedValue({ data: true, error: null })
  expect(await claimAiCredits('a', true, 'pack')).toBe(true)
  expect(h.rpc).toHaveBeenCalledWith('use_ai_credits', {
    p_account_id: 'a',
    p_credits: 1,
    p_balance: 'pack',
  })
})

it('says no when credits ran out or the claim failed', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  h.rpc.mockResolvedValue({ data: false, error: null })
  expect(await claimAiCredits('a', true, 'agent')).toBe(false)
  h.rpc.mockResolvedValue({ data: null, error: { message: 'x' } })
  expect(await claimAiCredits('a', true, 'agent')).toBe(false)
  h.rpc.mockImplementation(async () => {
    throw new Error('x')
  })
  expect(await claimAiCredits('a', true, 'agent')).toBe(false)
  log.mockRestore()
})

it('takes 2 for an answer, and gives back what was not used', async () => {
  const args = { config: { managed: true } as AiConfig, systemPrompt: '', messages: [] }
  const back = () => h.rpc.mock.calls.map(([fn, p]) => [fn, p.p_credits])
  h.rpc.mockResolvedValue({ data: true, error: null })
  await claimAiCredits('a', true, 'agent')
  h.generate.mockResolvedValue({ text: 'Hi', handoff: false })
  await generateClaimedReply('a', args)
  expect(back()).toEqual([['use_ai_credits', 2]])

  h.generate.mockResolvedValue({ text: '', handoff: true })
  await generateClaimedReply('a', args)
  h.generate.mockImplementation(async () => {
    throw new Error('down')
  })
  await expect(generateClaimedReply('a', args)).rejects.toThrow('down')
  expect(back().slice(1)).toEqual([['give_back_ai_credits', 1], ['give_back_ai_credits', 2]])
})
