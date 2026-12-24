import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { FakeTables } from '@/lib/flows/fake-db.test-helper'

const h = vi.hoisted(() => ({
  tables: {} as Record<string, Record<string, unknown>[]>,
  resolve: vi.fn<(...args: unknown[]) => Promise<object>>(async () => ({
    contactId: 'ct-1',
    conversationId: 'cv-1',
    conversationCreated: true,
  })),
  start: vi.fn<(...args: unknown[]) => Promise<object>>(async () => ({
    consumed: true,
    outcome: 'started',
  })),
}))

vi.mock('@/lib/flows/admin-client', async () => {
  const { createFakeDb } = await import('@/lib/flows/fake-db.test-helper')
  return { supabaseAdmin: () => createFakeDb(h.tables as FakeTables) }
})
vi.mock('@/lib/flows/events', () => ({ startFlowForKnownContact: h.start }))
vi.mock('@/lib/whatsapp/resolve-conversation', () => ({ resolveConversationByPhone: h.resolve }))

import { POST } from './route'

const TOKEN = 'ab'.repeat(24)

function call(body: string, token = TOKEN, type = 'application/json') {
  return POST(
    new Request(`http://localhost/api/flows/hook/${token}`, {
      method: 'POST',
      headers: { 'content-type': type },
      body,
    }),
    { params: Promise.resolve({ token }) },
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  h.tables = {
    conversations: [{ id: 'cv-1', account_id: 'acct-1' }],
    flows: [
      {
        id: 'flow-1',
        account_id: 'acct-1',
        status: 'active',
        trigger_type: 'webhook',
        trigger_config: { webhook_token: TOKEN, channel_ids: ['num-b'] },
      },
    ],
  }
})

describe('POST /api/flows/hook/[token]', () => {
  it('starts the bot for the customer, from the number the bot uses', async () => {
    const res = await call(JSON.stringify({ phone: '5550 0101', name: 'Sara', order: '1001' }))
    expect(await res.json()).toEqual({ started: true })
    expect(h.resolve.mock.calls[0].slice(1)).toEqual(['acct-1', '+97455500101', 'Sara'])
    expect(h.start.mock.calls[0][2]).toMatchObject({
      contactId: 'ct-1',
      vars: { phone: '5550 0101', name: 'Sara', order: '1001' },
    })
    expect(h.tables.conversations[0].whatsapp_config_id).toBe('num-b')
  })

  it('accepts a plain form', async () => {
    const res = await call('phone=55500101&name=Sara', TOKEN, 'application/x-www-form-urlencoded')
    expect(res.status).toBe(200)
  })

  it('says so when the customer is already in a bot', async () => {
    h.start.mockResolvedValueOnce({ consumed: true, outcome: 'duplicate_inbound_ignored' })
    expect(await (await call('{"phone":"55500101"}')).json()).toMatchObject({ started: false })
  })

  it('refuses wrong addresses, bots that are off, and bad data', async () => {
    expect((await call('{}', 'nope')).status).toBe(404)
    expect((await call('{"phone":"55500101"}', 'cd'.repeat(24))).status).toBe(404)
    expect((await call('not json')).status).toBe(400)
    expect((await call('{"name":"Sara"}')).status).toBe(400)
    expect((await call(JSON.stringify({ phone: '55500101', x: 'y'.repeat(70_000) }))).status).toBe(413)
    h.tables.flows[0].status = 'draft'
    expect((await call('{"phone":"55500101"}')).status).toBe(409)
    expect(h.start).not.toHaveBeenCalled()
  })
})
